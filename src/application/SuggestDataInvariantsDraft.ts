import path from 'node:path';
import {
  DATA_INVARIANTS_SCHEMA_VERSION,
  type DataInvariantRule,
  type SuggestedDataInvariantsDraft
} from '../domain/dataInvariants.js';
import type { DomainAuditFileBrief } from '../domain/domainAudit.js';
import { hasDataInvariantsConfig } from '../infrastructure/config/loadDataInvariantsConfig.js';
import { walkRepoFiles } from '../infrastructure/fs/RepoFileWalker.js';

const IGNORED_JSON_BASENAMES = new Set([
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'composer.json',
  'composer.lock',
  'itv.config.json',
  '.itvrc.json',
  'itv.invariants.json',
  'lighthouserc.json',
  'manifest.json',
  'jsr.json',
  'deno.json'
]);

const PREFERRED_DATA_DIR_REGEX =
  /(?:^|\/)(?:data|fixtures|snapshots|cache|storage|public\/data|tests\/fixtures)\//i;
const API_CLIENT_REGEX = /(?:client|api|fetch|repository|provider)/i;

export async function suggestDataInvariantsDraft(
  repoPath: string,
  inspectedFiles: readonly DomainAuditFileBrief[]
): Promise<SuggestedDataInvariantsDraft | undefined> {
  const [hasExistingConfig, jsonFiles] = await Promise.all([
    hasDataInvariantsConfig(repoPath),
    walkRepoFiles(repoPath, new Set(['.json', '.ndjson']), 80)
  ]);

  const candidateDataFiles = jsonFiles
    .map((f) => f.relativePath.replace(/\\/g, '/'))
    .filter((rel) => {
      const base = path.basename(rel).toLowerCase();
      if (IGNORED_JSON_BASENAMES.has(base)) return false;
      return !base.endsWith('.config.json');
    })
    .sort((a, b) => {
      const prefA = PREFERRED_DATA_DIR_REGEX.test(a) ? 0 : 1;
      const prefB = PREFERRED_DATA_DIR_REGEX.test(b) ? 0 : 1;
      if (prefA !== prefB) return prefA - prefB;
      return a.localeCompare(b);
    })
    .slice(0, 5);

  const signals: string[] = [];
  if (candidateDataFiles.length > 0) signals.push('local-data-files');
  if (inspectedFiles.some((f) => f.source === 'domain-dir')) signals.push('domain-models');
  if (inspectedFiles.some((f) => API_CLIENT_REGEX.test(f.relativePath))) signals.push('api-client');

  if (signals.length === 0) return undefined;

  const detectedCategories = new Set(
    inspectedFiles.flatMap((f) => f.risks.map((r) => r.category))
  );
  const samplePath = candidateDataFiles[0] ?? 'data/snapshot.json';
  const rules: DataInvariantRule[] = [
    {
      id: 'unique-id',
      type: 'unique',
      dataset: 'primary',
      field: 'id',
      severity: 'error'
    },
    {
      id: 'clean-strings',
      type: 'string_hygiene',
      dataset: 'primary',
      severity: 'warn'
    }
  ];

  if (
    detectedCategories.has('rounding-division-dates') ||
    detectedCategories.has('aggregation-double-count')
  ) {
    rules.push({
      id: 'totals-reconcile',
      type: 'sum_equals',
      dataset: 'primary',
      fields: ['subtotal', 'tax'],
      totalField: 'total',
      tolerance: 0.01,
      severity: 'error'
    });
  }

  if (
    detectedCategories.has('geospatial-proximity') ||
    detectedCategories.has('aggregation-double-count')
  ) {
    rules.push({
      id: 'group-anomaly-check',
      type: 'group_outlier',
      dataset: 'primary',
      groupBy: 'category',
      field: 'value',
      severity: 'warn'
    });
  }

  return {
    hasExistingConfig,
    detectedSignals: signals,
    candidateDataFiles,
    draftConfig: {
      schemaVersion: DATA_INVARIANTS_SCHEMA_VERSION,
      datasets: {
        primary: {
          path: samplePath,
          ...(samplePath.toLowerCase().endsWith('.ndjson') ? { format: 'ndjson' } : {})
        }
      },
      rules
    }
  };
}
