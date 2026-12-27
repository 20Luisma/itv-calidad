import type {
  DataInvariantRule,
  DataInvariantRuleResult,
  DataInvariantViolationSample,
  EnumRule,
  ExpressionRule,
  ForeignKeyRule,
  InvariantSeverity,
  RangeRule,
  SumEqualsRule,
  UniqueRule
} from './dataInvariants.js';
import {
  evalGroupOutlierRule,
  evalStringHygieneRule,
  evaluateCountedRows
} from './dataInvariantStats.js';
import type { SupportedLang } from './i18n.js';
import { evaluateSafeBooleanExpression, getNestedValue } from './safeExpression.js';

type DataRecord = Readonly<Record<string, unknown>>;
type DatasetMap = Readonly<Record<string, readonly DataRecord[]>>;
type RuleEvalOutput = { readonly count: number; readonly samples: DataInvariantViolationSample[] };

function isNullish(value: unknown): boolean {
  return value === null || value === undefined;
}

function evalForeignKey(rule: ForeignKeyRule, rows: readonly DataRecord[], datasets: DatasetMap): RuleEvalOutput {
  const validKeys = new Set<string>();
  for (const row of datasets[rule.targetDataset] ?? []) {
    const keyVal = getNestedValue(row, rule.targetField);
    if (!isNullish(keyVal)) validKeys.add(String(keyVal));
  }
  return evaluateCountedRows(rows, (row) => {
    const val = getNestedValue(row, rule.field);
    if (isNullish(val)) return rule.allowNull ? null : `${rule.field}=null`;
    return validKeys.has(String(val))
      ? null
      : `${rule.field}=${String(val)} -> missing in ${rule.targetDataset}`;
  });
}

function evalSumEquals(rule: SumEqualsRule, rows: readonly DataRecord[]): RuleEvalOutput {
  const tol = rule.tolerance ?? 1e-4;
  return evaluateCountedRows(rows, (row) => {
    let sum = 0;
    for (const f of rule.fields) {
      const val = getNestedValue(row, f);
      if (typeof val !== 'number' || !Number.isFinite(val)) return `${f}=${String(val)}`;
      sum += val;
    }
    const total = getNestedValue(row, rule.totalField);
    if (typeof total !== 'number' || !Number.isFinite(total)) return `${rule.totalField}=${String(total)}`;
    return Math.abs(sum - total) > tol
      ? `sum=${Number(sum.toFixed(6))} != ${rule.totalField}=${total}`
      : null;
  });
}

function evalExpression(rule: ExpressionRule, rows: readonly DataRecord[]): RuleEvalOutput {
  const tol = rule.tolerance ?? 1e-4;
  return evaluateCountedRows(rows, (row) => {
    const res = evaluateSafeBooleanExpression(rule.expression, row, tol);
    if (!res.ok) return res.error;
    return res.passed ? null : res.detail;
  });
}

function evalRange(rule: RangeRule, rows: readonly DataRecord[]): RuleEvalOutput {
  return evaluateCountedRows(rows, (row) => {
    const val = getNestedValue(row, rule.field);
    if (isNullish(val)) return rule.allowNull ? null : `${rule.field}=null`;
    if (typeof val !== 'number' || !Number.isFinite(val)) return `${rule.field}=${String(val)}`;
    if (rule.min !== undefined && val < rule.min) return `${rule.field}=${val} < ${rule.min}`;
    if (rule.max !== undefined && val > rule.max) return `${rule.field}=${val} > ${rule.max}`;
    return null;
  });
}

function evalEnum(rule: EnumRule, rows: readonly DataRecord[]): RuleEvalOutput {
  const allowed = new Set<string | number | boolean>(rule.allowed);
  return evaluateCountedRows(rows, (row) => {
    const val = getNestedValue(row, rule.field);
    if (isNullish(val)) return rule.allowNull ? null : `${rule.field}=null`;
    const isPrimitive = typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean';
    return !isPrimitive || !allowed.has(val) ? `${rule.field}=${String(val)}` : null;
  });
}

function evalUnique(rule: UniqueRule, rows: readonly DataRecord[]): RuleEvalOutput {
  const keyFields = rule.fields ?? (rule.field ? [rule.field] : []);
  const seen = new Map<string, number>();
  return evaluateCountedRows(rows, (row, idx) => {
    const values = keyFields.map((f) => getNestedValue(row, f));
    if (rule.ignoreNull && values.every(isNullish)) return null;
    const key = JSON.stringify(values);
    const first = seen.get(key);
    if (first !== undefined) return `duplicate key ${key} (first at #${first})`;
    seen.set(key, idx);
    return null;
  });
}

const RULE_EVALUATORS: Record<
  DataInvariantRule['type'],
  (rule: DataInvariantRule, rows: readonly DataRecord[], datasets: DatasetMap) => RuleEvalOutput
> = {
  foreign_key: (rule, rows, datasets) => evalForeignKey(rule as ForeignKeyRule, rows, datasets),
  sum_equals: (rule, rows) => evalSumEquals(rule as SumEqualsRule, rows),
  expression: (rule, rows) => evalExpression(rule as ExpressionRule, rows),
  range: (rule, rows) => evalRange(rule as RangeRule, rows),
  enum: (rule, rows) => evalEnum(rule as EnumRule, rows),
  unique: (rule, rows) => evalUnique(rule as UniqueRule, rows),
  string_hygiene: (rule, rows) => evalStringHygieneRule(rule as Extract<DataInvariantRule, { type: 'string_hygiene' }>, rows),
  group_outlier: (rule, rows) => evalGroupOutlierRule(rule as Extract<DataInvariantRule, { type: 'group_outlier' }>, rows)
};

export function evaluateInvariantRule(
  rule: DataInvariantRule,
  datasets: DatasetMap,
  lang: SupportedLang
): DataInvariantRuleResult {
  const severity: InvariantSeverity =
    rule.severity ?? (rule.type === 'group_outlier' ? 'warn' : 'error');
  const rows = datasets[rule.dataset];
  if (!rows) {
    return {
      id: rule.id,
      type: rule.type,
      dataset: rule.dataset,
      severity,
      status: severity === 'warn' ? 'warn' : 'fail',
      checkedRecords: 0,
      violationCount: 1,
      message:
        lang === 'en'
          ? `Dataset "${rule.dataset}" is not defined.`
          : `El dataset "${rule.dataset}" no está definido.`,
      samples: [{ recordIndex: -1, detail: `Missing dataset: ${rule.dataset}` }]
    };
  }

  const { count, samples } = RULE_EVALUATORS[rule.type](rule, rows, datasets);
  if (count === 0) {
    return {
      id: rule.id,
      type: rule.type,
      dataset: rule.dataset,
      severity,
      status: 'pass',
      checkedRecords: rows.length,
      violationCount: 0,
      message:
        lang === 'en'
          ? `OK (${rows.length} records verified).`
          : `OK (${rows.length} registros verificados).`,
      samples: []
    };
  }

  return {
    id: rule.id,
    type: rule.type,
    dataset: rule.dataset,
    severity,
    status: severity === 'warn' ? 'warn' : 'fail',
    checkedRecords: rows.length,
    violationCount: count,
    message:
      lang === 'en'
        ? `${count} violation(s) found across ${rows.length} records.`
        : `${count} incumplimiento(s) detectado(s) en ${rows.length} registros.`,
    samples
  };
}
