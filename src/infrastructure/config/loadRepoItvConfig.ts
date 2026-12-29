import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { STATION_CATALOG } from '../../domain/catalog.js';
import type { SupportedLang } from '../../domain/i18n.js';
import {
  SKIP_REASON_CODES,
  type ComplianceProfile,
  type LegalChecksConfig,
  type RuleException,
  type SkipReasonCode,
  type StationId
} from '../../domain/types.js';

const VALID_STATION_IDS = new Set<StationId>(Object.keys(STATION_CATALOG) as StationId[]);
const VALID_SKIP_REASONS = new Set<string>(SKIP_REASON_CODES);
const VALID_COMPLIANCE_PROFILES = new Set<ComplianceProfile>(['eu']);

export interface RepoItvConfig {
  readonly minCoverage?: number;
  readonly commandTimeoutMs?: number;
  readonly targetUrl?: string;
  readonly lang?: SupportedLang;
  readonly skipStations?: readonly StationId[];
  readonly failOnSkipReasons?: readonly SkipReasonCode[];
  readonly compliance?: readonly ComplianceProfile[];
  readonly legalChecks?: LegalChecksConfig;
  readonly ruleExceptions?: readonly RuleException[];
}

export interface LoadedRepoItvConfig {
  readonly config: RepoItvConfig;
  readonly sourceFile?: string;
}

const CONFIG_FILENAMES = ['itv.config.json', '.itvrc.json'] as const;

function sanitizeRuleExceptions(raw: unknown): RuleException[] {
  if (!Array.isArray(raw)) return [];
  const valid: RuleException[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const item = entry as Record<string, unknown>;
    const ruleId = typeof item.ruleId === 'string' ? item.ruleId.trim() : '';
    const reason = typeof item.reason === 'string' ? item.reason.trim() : '';
    if (!ruleId || !reason) continue;

    if ('file' in item && item.file !== undefined) {
      if (typeof item.file !== 'string' || item.file.trim().length === 0) {
        continue;
      }
      valid.push({
        ruleId,
        reason,
        file: item.file.trim()
      });
      continue;
    }

    valid.push({ ruleId, reason });
  }
  return valid;
}

function sanitizeConfig(raw: unknown): RepoItvConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const obj = raw as Record<string, unknown>;
  const out: {
    minCoverage?: number;
    commandTimeoutMs?: number;
    targetUrl?: string;
    lang?: SupportedLang;
    skipStations?: StationId[];
    failOnSkipReasons?: SkipReasonCode[];
    compliance?: ComplianceProfile[];
    legalChecks?: LegalChecksConfig;
    ruleExceptions?: RuleException[];
  } = {};

  if (
    typeof obj.minCoverage === 'number' &&
    Number.isFinite(obj.minCoverage) &&
    obj.minCoverage >= 0 &&
    obj.minCoverage <= 100
  ) {
    out.minCoverage = obj.minCoverage;
  }

  if (
    typeof obj.commandTimeoutMs === 'number' &&
    Number.isFinite(obj.commandTimeoutMs) &&
    obj.commandTimeoutMs >= 5_000 &&
    obj.commandTimeoutMs <= 600_000
  ) {
    out.commandTimeoutMs = obj.commandTimeoutMs;
  }

  if (typeof obj.targetUrl === 'string' && obj.targetUrl.trim().length > 0) {
    out.targetUrl = obj.targetUrl.trim();
  }

  if (obj.lang === 'es' || obj.lang === 'en') {
    out.lang = obj.lang;
  }

  if (Array.isArray(obj.skipStations)) {
    const valid = obj.skipStations.filter(
      (id): id is StationId => typeof id === 'string' && VALID_STATION_IDS.has(id as StationId)
    );
    if (valid.length > 0) {
      out.skipStations = [...new Set(valid)];
    }
  }

  if (Array.isArray(obj.failOnSkipReasons)) {
    const valid = obj.failOnSkipReasons.filter(
      (code): code is SkipReasonCode => typeof code === 'string' && VALID_SKIP_REASONS.has(code)
    );
    if (valid.length > 0) {
      out.failOnSkipReasons = [...new Set(valid)];
    }
  }

  if (Array.isArray(obj.compliance)) {
    const validProfiles = obj.compliance
      .filter((p): p is string => typeof p === 'string')
      .map((p) => p.trim().toLowerCase())
      .filter((p): p is ComplianceProfile => VALID_COMPLIANCE_PROFILES.has(p as ComplianceProfile));
    if (validProfiles.length > 0) {
      out.compliance = [...new Set(validProfiles)];
    }
  }

  if (obj.legalChecks && typeof obj.legalChecks === 'object' && !Array.isArray(obj.legalChecks)) {
    const rawLegal = obj.legalChecks as Record<string, unknown>;
    const legal: {
      enabled?: boolean;
      failOnFindings?: boolean;
      requireLegalFiles?: boolean;
    } = {};
    if (typeof rawLegal.enabled === 'boolean') legal.enabled = rawLegal.enabled;
    if (typeof rawLegal.failOnFindings === 'boolean') legal.failOnFindings = rawLegal.failOnFindings;
    if (typeof rawLegal.requireLegalFiles === 'boolean') {
      legal.requireLegalFiles = rawLegal.requireLegalFiles;
    }
    if (Object.keys(legal).length > 0) {
      out.legalChecks = legal;
    }
  }

  const ruleExceptions = sanitizeRuleExceptions(obj.ruleExceptions);
  if (ruleExceptions.length > 0) {
    out.ruleExceptions = ruleExceptions;
  }

  return out;
}

export async function loadRepoItvConfig(repoPath: string): Promise<LoadedRepoItvConfig> {
  for (const filename of CONFIG_FILENAMES) {
    const fullPath = path.join(repoPath, filename);
    try {
      const content = await readFile(fullPath, 'utf8');
      const parsed: unknown = JSON.parse(content);
      return {
        config: sanitizeConfig(parsed),
        sourceFile: filename
      };
    } catch {
      // Archivo ausente o JSON inválido: probar siguiente candidato sin romper la inspección
    }
  }
  return { config: {} };
}
