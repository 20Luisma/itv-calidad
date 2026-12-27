import type {
  DataInvariantViolationSample,
  GroupOutlierRule,
  StringHygieneRule
} from './dataInvariants.js';
import { getNestedValue } from './safeExpression.js';

type DataRecord = Readonly<Record<string, unknown>>;

export const MAX_INVARIANT_SAMPLES = 5;
const PLACEHOLDER_REGEX = /%%|\bundefined\b|\bNaN\b|\[object Object\]|\uFFFD/;

export function pushInvariantSample(
  samples: DataInvariantViolationSample[],
  recordIndex: number,
  detail: string
): void {
  if (samples.length < MAX_INVARIANT_SAMPLES) {
    samples.push({ recordIndex, detail });
  }
}

export function evaluateCountedRows(
  rows: readonly DataRecord[],
  checkRow: (row: DataRecord, index: number) => string | null
): { readonly count: number; readonly samples: DataInvariantViolationSample[] } {
  const samples: DataInvariantViolationSample[] = [];
  let count = 0;
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (!row) continue;
    const failure = checkRow(row, i);
    if (failure !== null) {
      count += 1;
      pushInvariantSample(samples, i, failure);
    }
  }
  return { count, samples };
}

function computeMedian(sortedValues: readonly number[]): number {
  const mid = Math.floor(sortedValues.length / 2);
  const right = sortedValues[mid] ?? 0;
  if (sortedValues.length % 2 === 1) return right;
  const left = sortedValues[mid - 1] ?? 0;
  return (left + right) / 2;
}

function findHygieneIssue(rule: StringHygieneRule, key: string, text: string): string | null {
  if (rule.forbidPlaceholders !== false && PLACEHOLDER_REGEX.test(text)) {
    return `${key}: placeholder/corrupt "${text.slice(0, 48)}"`;
  }
  if (rule.forbidDoubleSpaces !== false && /  +/.test(text)) {
    return `${key}: double space "${text.slice(0, 48)}"`;
  }
  if (rule.forbidEdgeWhitespace === true && text !== text.trim()) {
    return `${key}: edge whitespace "${text.slice(0, 48)}"`;
  }
  return null;
}

export function evalStringHygieneRule(rule: StringHygieneRule, rows: readonly DataRecord[]) {
  return evaluateCountedRows(rows, (row) => {
    const targets = rule.fields ?? Object.keys(row);
    for (const key of targets) {
      const val = getNestedValue(row, key);
      if (typeof val !== 'string') continue;
      const issue = findHygieneIssue(rule, key, val);
      if (issue) return issue;
    }
    return null;
  });
}

export function evalGroupOutlierRule(rule: GroupOutlierRule, rows: readonly DataRecord[]) {
  const threshold = rule.threshold ?? 3.5;
  const minSize = rule.minGroupSize ?? 4;
  const zeroMadRatio = rule.zeroMadRatio ?? 0.5;
  const groups = new Map<string, Array<{ index: number; value: number }>>();

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (!row) continue;
    const val = getNestedValue(row, rule.field);
    if (typeof val !== 'number' || !Number.isFinite(val)) continue;
    const groupKey = String(getNestedValue(row, rule.groupBy) ?? 'default');
    const bucket = groups.get(groupKey) ?? [];
    bucket.push({ index: i, value: val });
    groups.set(groupKey, bucket);
  }

  const samples: DataInvariantViolationSample[] = [];
  let count = 0;
  for (const [groupKey, entries] of groups.entries()) {
    if (entries.length < minSize) continue;
    const sorted = entries.map((e) => e.value).sort((a, b) => a - b);
    const median = computeMedian(sorted);
    const absDevs = sorted.map((v) => Math.abs(v - median)).sort((a, b) => a - b);
    const mad = computeMedian(absDevs);
    for (const entry of entries) {
      const deviation = Math.abs(entry.value - median);
      const isOutlier =
        mad > 0
          ? (0.6745 * deviation) / mad > threshold
          : deviation > 0 && (median === 0 || deviation / Math.abs(median) >= zeroMadRatio);
      if (isOutlier) {
        count += 1;
        pushInvariantSample(
          samples,
          entry.index,
          `group=${groupKey} ${rule.field}=${entry.value} (median=${median})`
        );
      }
    }
  }
  return { count, samples };
}
