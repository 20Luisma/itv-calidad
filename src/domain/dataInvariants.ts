import type { SupportedLang } from './i18n.js';
import type { Finding } from './types.js';

export const DATA_INVARIANTS_SCHEMA_VERSION = '1.0.0' as const;

export const INVARIANT_RULE_TYPES = [
  'foreign_key',
  'sum_equals',
  'expression',
  'range',
  'enum',
  'unique',
  'string_hygiene',
  'group_outlier'
] as const;

export type InvariantRuleType = (typeof INVARIANT_RULE_TYPES)[number];

export type InvariantSeverity = 'error' | 'warn';

export interface InvariantDatasetConfig {
  readonly path: string;
  readonly format?: 'json' | 'ndjson';
  readonly recordsPath?: string;
}

export interface CustomInvariantCommandConfig {
  readonly binary: string;
  readonly args: readonly string[];
  readonly severity?: InvariantSeverity;
}

interface DataInvariantRuleBase {
  readonly id: string;
  readonly description?: string;
  readonly dataset: string;
  readonly severity?: InvariantSeverity;
}

export interface ForeignKeyRule extends DataInvariantRuleBase {
  readonly type: 'foreign_key';
  readonly field: string;
  readonly targetDataset: string;
  readonly targetField: string;
  readonly allowNull?: boolean;
}

export interface SumEqualsRule extends DataInvariantRuleBase {
  readonly type: 'sum_equals';
  readonly fields: readonly string[];
  readonly totalField: string;
  readonly tolerance?: number;
}

export interface ExpressionRule extends DataInvariantRuleBase {
  readonly type: 'expression';
  readonly expression: string;
  readonly tolerance?: number;
}

export interface RangeRule extends DataInvariantRuleBase {
  readonly type: 'range';
  readonly field: string;
  readonly min?: number;
  readonly max?: number;
  readonly allowNull?: boolean;
}

export interface EnumRule extends DataInvariantRuleBase {
  readonly type: 'enum';
  readonly field: string;
  readonly allowed: readonly (string | number | boolean)[];
  readonly allowNull?: boolean;
}

export interface UniqueRule extends DataInvariantRuleBase {
  readonly type: 'unique';
  readonly field?: string;
  readonly fields?: readonly string[];
  readonly ignoreNull?: boolean;
}

export interface StringHygieneRule extends DataInvariantRuleBase {
  readonly type: 'string_hygiene';
  readonly fields?: readonly string[];
  readonly forbidDoubleSpaces?: boolean;
  readonly forbidPlaceholders?: boolean;
  readonly forbidEdgeWhitespace?: boolean;
}

export interface GroupOutlierRule extends DataInvariantRuleBase {
  readonly type: 'group_outlier';
  readonly groupBy: string;
  readonly field: string;
  readonly threshold?: number;
  readonly minGroupSize?: number;
  readonly zeroMadRatio?: number;
}

export type DataInvariantRule =
  | ForeignKeyRule
  | SumEqualsRule
  | ExpressionRule
  | RangeRule
  | EnumRule
  | UniqueRule
  | StringHygieneRule
  | GroupOutlierRule;

export interface DataInvariantsConfig {
  readonly schemaVersion: string;
  readonly datasets: Readonly<Record<string, InvariantDatasetConfig>>;
  readonly rules: readonly DataInvariantRule[];
  readonly customCommand?: CustomInvariantCommandConfig | string;
  readonly runRepoScript?: boolean;
}

export interface DataInvariantViolationSample {
  readonly recordIndex: number;
  readonly detail: string;
}

export interface DataInvariantRuleResult {
  readonly id: string;
  readonly type: InvariantRuleType;
  readonly dataset: string;
  readonly severity: InvariantSeverity;
  readonly status: 'pass' | 'warn' | 'fail';
  readonly checkedRecords: number;
  readonly violationCount: number;
  readonly message: string;
  readonly samples: readonly DataInvariantViolationSample[];
}

export interface CustomCommandAuditResult {
  readonly command: string;
  readonly exitCode: number | null;
  readonly severity: InvariantSeverity;
  readonly status: 'pass' | 'warn' | 'fail';
  readonly durationMs: number;
  readonly summary: string;
}

export interface DataInvariantsSummary {
  readonly datasetsLoaded: number;
  readonly totalRecords: number;
  readonly totalRules: number;
  readonly passed: number;
  readonly warnings: number;
  readonly errors: number;
}

export interface DataInvariantsReport {
  readonly schemaVersion: typeof DATA_INVARIANTS_SCHEMA_VERSION;
  readonly generatedAt: string;
  readonly lang: SupportedLang;
  readonly readOnly: true;
  readonly configFile?: string;
  readonly status: 'pass' | 'warn' | 'fail';
  readonly blocksPush: boolean;
  readonly durationMs: number;
  readonly summary: DataInvariantsSummary;
  readonly rules: readonly DataInvariantRuleResult[];
  readonly customCommand?: CustomCommandAuditResult;
  readonly findings: readonly Finding[];
}

export interface SuggestedDataInvariantsDraft {
  readonly hasExistingConfig: boolean;
  readonly detectedSignals: readonly string[];
  readonly candidateDataFiles: readonly string[];
  readonly draftConfig: DataInvariantsConfig;
}
