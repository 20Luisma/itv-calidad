import type {
  CustomCommandAuditResult,
  CustomInvariantCommandConfig,
  DataInvariantsConfig,
  InvariantSeverity
} from '../domain/dataInvariants.js';
import type { SupportedLang } from '../domain/i18n.js';
import type { CommandExecutor, RepoStack } from '../domain/types.js';

export interface SafeCommandSpec {
  readonly binary: string;
  readonly args: readonly string[];
  readonly severity: InvariantSeverity;
}

const SHELL_META_REGEX = /[;&|`$><\n\r]/;
const TOKEN_REGEX = /"([^"]*)"|'([^']*)'|(\S+)/g;

export function parseSafeCustomCommand(raw: CustomInvariantCommandConfig | string): SafeCommandSpec {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed || SHELL_META_REGEX.test(trimmed)) {
      throw new Error('customCommand contains disallowed shell metacharacters or is empty.');
    }
    const tokens: string[] = [];
    TOKEN_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = TOKEN_REGEX.exec(trimmed)) !== null) {
      tokens.push(match[1] ?? match[2] ?? match[3] ?? '');
    }
    const binary = tokens[0];
    if (!binary) throw new Error('customCommand requires a binary name.');
    return { binary, args: tokens.slice(1), severity: 'error' };
  }

  const binary = raw.binary?.trim() ?? '';
  if (!binary || /\s/.test(binary) || SHELL_META_REGEX.test(binary)) {
    throw new Error('customCommand.binary must be a valid executable name without shell operators.');
  }
  if (!Array.isArray(raw.args) || raw.args.some((arg) => typeof arg !== 'string')) {
    throw new Error('customCommand.args must be an array of strings.');
  }
  return { binary, args: raw.args, severity: raw.severity ?? 'error' };
}

export function resolveRepoScriptCommand(
  stack: RepoStack,
  config: DataInvariantsConfig | null
): SafeCommandSpec | null {
  if (config?.customCommand !== undefined) {
    return parseSafeCustomCommand(config.customCommand);
  }
  if (config?.runRepoScript === false) {
    return null;
  }
  if (stack.hasPackageJson && stack.packageScripts['test:invariants']) {
    return { binary: 'npm', args: ['run', 'test:invariants'], severity: 'error' };
  }
  if (stack.hasComposerJson && stack.composerScripts['test:invariants']) {
    return { binary: 'composer', args: ['test:invariants'], severity: 'error' };
  }
  return null;
}

export async function runCustomInvariantsCommand(
  commandSpec: SafeCommandSpec,
  repoPath: string,
  executor: CommandExecutor,
  timeoutMs: number,
  lang: SupportedLang,
  signal?: AbortSignal
): Promise<CustomCommandAuditResult> {
  const res = await executor.run(commandSpec.binary, commandSpec.args, {
    cwd: repoPath,
    timeoutMs,
    ...(signal ? { signal } : {})
  });
  const ok = !res.notFound && !res.timedOut && res.exitCode === 0;
  if (ok) {
    return {
      command: res.command,
      exitCode: res.exitCode,
      severity: commandSpec.severity,
      status: 'pass',
      durationMs: res.durationMs,
      summary: lang === 'en' ? 'Custom invariants script passed.' : 'Script de invariantes superado.'
    };
  }
  const detail = res.notFound
    ? `Binary not found: ${commandSpec.binary}`
    : res.timedOut
      ? `Timeout after ${timeoutMs} ms`
      : (res.stderr || res.stdout || `Exit code ${String(res.exitCode)}`).slice(-240);
  return {
    command: res.command,
    exitCode: res.exitCode,
    severity: commandSpec.severity,
    status: commandSpec.severity === 'warn' ? 'warn' : 'fail',
    durationMs: res.durationMs,
    summary: detail
  };
}
