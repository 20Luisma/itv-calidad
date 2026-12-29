import type { Finding, RuleException } from './types.js';

function normalizeRepoPath(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/^\.\//, '');
}

function matchesException(finding: Finding, exception: RuleException): boolean {
  if (!finding.ruleId || exception.ruleId !== finding.ruleId) {
    return false;
  }
  if (!exception.file) {
    return true;
  }
  if (!finding.file) {
    return false;
  }
  const normalizedTarget = normalizeRepoPath(finding.file);
  const normalizedPattern = normalizeRepoPath(exception.file);
  if (normalizedPattern.endsWith('/')) {
    return normalizedTarget.startsWith(normalizedPattern);
  }
  return normalizedTarget === normalizedPattern;
}

export function applyRuleExceptions(
  findings: readonly Finding[],
  exceptions?: readonly RuleException[]
): { readonly findings: Finding[]; readonly suppressedCount: number } {
  if (!exceptions || exceptions.length === 0) {
    return { findings: [...findings], suppressedCount: 0 };
  }

  const kept: Finding[] = [];
  let suppressedCount = 0;

  for (const finding of findings) {
    if (exceptions.some((exception) => matchesException(finding, exception))) {
      suppressedCount += 1;
    } else {
      kept.push(finding);
    }
  }

  return { findings: kept, suppressedCount };
}

export function finalizeStationFindings(
  findings: readonly Finding[],
  exceptions: readonly RuleException[] | undefined,
  initialHardFailed: boolean,
  outputs: string[]
): {
  readonly findings: Finding[];
  readonly hardFailed: boolean;
  readonly status: 'pass' | 'warn' | 'fail';
} {
  const { findings: effectiveFindings, suppressedCount } = applyRuleExceptions(
    findings,
    exceptions
  );
  const hardFailed = initialHardFailed || effectiveFindings.some((f) => f.severity === 'error');
  if (suppressedCount > 0) {
    outputs.push(`Excepciones justificadas aplicadas (itv.config.json): ${suppressedCount}.`);
  }
  const status: 'pass' | 'warn' | 'fail' = hardFailed
    ? 'fail'
    : effectiveFindings.length > 0
      ? 'warn'
      : 'pass';
  return { findings: effectiveFindings, hardFailed, status };
}
