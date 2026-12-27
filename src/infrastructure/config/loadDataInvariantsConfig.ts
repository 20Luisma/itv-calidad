import { access, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  DATA_INVARIANTS_SCHEMA_VERSION,
  INVARIANT_RULE_TYPES,
  type DataInvariantRule,
  type DataInvariantsConfig,
  type InvariantDatasetConfig
} from '../../domain/dataInvariants.js';
import { getNestedValue } from '../../domain/safeExpression.js';

export const DEFAULT_INVARIANTS_FILENAME = 'itv.invariants.json';

const MAX_DATASET_BYTES = 10 * 1024 * 1024;
const MAX_DATASET_RECORDS = 50_000;
const VALID_RULE_TYPES = new Set<string>(INVARIANT_RULE_TYPES);

export function resolveSafeRepoPath(repoPath: string, relativeTarget: string): string {
  const trimmed = relativeTarget.trim();
  if (!trimmed || path.isAbsolute(trimmed)) {
    throw new Error(`Invalid relative path inside repository: ${relativeTarget}`);
  }
  const resolvedRoot = path.resolve(repoPath);
  const resolvedTarget = path.resolve(resolvedRoot, trimmed);
  if (!resolvedTarget.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error(`Path escapes repository boundary: ${relativeTarget}`);
  }
  return resolvedTarget;
}

export async function hasDataInvariantsConfig(
  repoPath: string,
  configFile = DEFAULT_INVARIANTS_FILENAME
): Promise<boolean> {
  try {
    const fullPath = resolveSafeRepoPath(repoPath, configFile);
    await access(fullPath);
    return true;
  } catch {
    return false;
  }
}

function validateConfig(raw: unknown, configFile: string): DataInvariantsConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`${configFile} must be a JSON object.`);
  }
  const obj = raw as Record<string, unknown>;
  if (!obj.datasets || typeof obj.datasets !== 'object' || Array.isArray(obj.datasets)) {
    throw new Error(`${configFile} requires a "datasets" object.`);
  }
  if (!Array.isArray(obj.rules)) {
    throw new Error(`${configFile} requires a "rules" array.`);
  }

  const datasets: Record<string, InvariantDatasetConfig> = {};
  for (const [name, entry] of Object.entries(obj.datasets as Record<string, unknown>)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`Dataset "${name}" in ${configFile} must be an object.`);
    }
    const ds = entry as Record<string, unknown>;
    if (typeof ds.path !== 'string' || ds.path.trim().length === 0) {
      throw new Error(`Dataset "${name}" requires a non-empty "path" string.`);
    }
    datasets[name] = {
      path: ds.path.trim(),
      ...(ds.format === 'json' || ds.format === 'ndjson' ? { format: ds.format } : {}),
      ...(typeof ds.recordsPath === 'string' && ds.recordsPath.trim().length > 0
        ? { recordsPath: ds.recordsPath.trim() }
        : {})
    };
  }

  const rules: DataInvariantRule[] = [];
  for (const rawRule of obj.rules) {
    if (!rawRule || typeof rawRule !== 'object' || Array.isArray(rawRule)) {
      throw new Error(`Each rule in ${configFile} must be an object.`);
    }
    const ruleObj = rawRule as Record<string, unknown>;
    if (typeof ruleObj.id !== 'string' || typeof ruleObj.dataset !== 'string') {
      throw new Error(`Each rule in ${configFile} requires "id" and "dataset" strings.`);
    }
    if (typeof ruleObj.type !== 'string' || !VALID_RULE_TYPES.has(ruleObj.type)) {
      throw new Error(`Unsupported rule type "${String(ruleObj.type)}" in ${configFile}.`);
    }
    rules.push(rawRule as DataInvariantRule);
  }

  return {
    schemaVersion:
      typeof obj.schemaVersion === 'string' ? obj.schemaVersion : DATA_INVARIANTS_SCHEMA_VERSION,
    datasets,
    rules,
    ...(obj.customCommand !== undefined
      ? {
          customCommand: obj.customCommand as NonNullable<DataInvariantsConfig['customCommand']>
        }
      : {}),
    ...(typeof obj.runRepoScript === 'boolean' ? { runRepoScript: obj.runRepoScript } : {})
  };
}

export async function loadDataInvariantsConfig(
  repoPath: string,
  explicitConfigFile?: string
): Promise<{ readonly config: DataInvariantsConfig; readonly configFile: string } | null> {
  const configFile = explicitConfigFile?.trim() || DEFAULT_INVARIANTS_FILENAME;
  const fullPath = resolveSafeRepoPath(repoPath, configFile);
  let rawText: string;
  try {
    rawText = await readFile(fullPath, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' && !explicitConfigFile) {
      return null;
    }
    throw new Error(`Unable to read ${configFile}: ${error instanceof Error ? error.message : String(error)}`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    throw new Error(`Invalid JSON in ${configFile}: ${error instanceof Error ? error.message : String(error)}`);
  }

  return {
    config: validateConfig(parsed, configFile),
    configFile
  };
}

function asRecordArray(value: unknown, datasetName: string): Readonly<Record<string, unknown>>[] {
  if (!Array.isArray(value)) {
    throw new Error(`Dataset "${datasetName}" did not resolve to an array of records.`);
  }
  if (value.length > MAX_DATASET_RECORDS) {
    throw new Error(`Dataset "${datasetName}" exceeds ${MAX_DATASET_RECORDS} record limit.`);
  }
  return value.map((item, idx) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`Dataset "${datasetName}" record #${idx} must be a JSON object.`);
    }
    return item as Record<string, unknown>;
  });
}

export async function loadDatasets(
  repoPath: string,
  config: DataInvariantsConfig
): Promise<{
  readonly datasets: Readonly<Record<string, readonly Readonly<Record<string, unknown>>[]>>;
  readonly totalRecords: number;
}> {
  const datasets: Record<string, readonly Readonly<Record<string, unknown>>[]> = {};
  let totalRecords = 0;

  for (const [name, dsConfig] of Object.entries(config.datasets)) {
    const fullPath = resolveSafeRepoPath(repoPath, dsConfig.path);
    const info = await stat(fullPath);
    if (info.size > MAX_DATASET_BYTES) {
      throw new Error(`Dataset "${name}" exceeds ${MAX_DATASET_BYTES} bytes limit.`);
    }
    const content = await readFile(fullPath, 'utf8');
    const isNdjson =
      dsConfig.format === 'ndjson' || dsConfig.path.toLowerCase().endsWith('.ndjson');

    let records: Readonly<Record<string, unknown>>[];
    if (isNdjson) {
      const parsedLines = content
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .map((line) => JSON.parse(line) as unknown);
      records = asRecordArray(parsedLines, name);
    } else {
      const parsed: unknown = JSON.parse(content);
      const target =
        dsConfig.recordsPath && parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? getNestedValue(parsed as Record<string, unknown>, dsConfig.recordsPath)
          : parsed;
      records = asRecordArray(target, name);
    }

    datasets[name] = records;
    totalRecords += records.length;
  }

  return { datasets, totalRecords };
}
