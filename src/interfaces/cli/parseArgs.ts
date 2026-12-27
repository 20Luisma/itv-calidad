import { resolveLang, type SupportedLang } from '../../domain/i18n.js';
import type { ComplianceProfile } from '../../domain/types.js';

const VALID_COMPLIANCE_PROFILES = new Set<ComplianceProfile>(['eu']);

export interface CliOptions {
  readonly repoPath: string;
  readonly slowMotionMs: number;
  readonly minCoverage: number;
  readonly format: 'pretty' | 'json' | 'markdown' | 'sarif';
  readonly showHelp: boolean;
  readonly startMcp: boolean;
  readonly initHook: boolean;
  readonly force: boolean;
  readonly domainBrief: boolean;
  readonly invariants: boolean;
  readonly lang: SupportedLang;
  readonly targetUrl?: string;
  readonly diffBase?: string;
  readonly invariantsConfig?: string;
  readonly compliance?: readonly ComplianceProfile[];
}

export function parseCliArgs(argv: readonly string[], defaultRepoPath: string): CliOptions {
  let repoPath = defaultRepoPath;
  let slowMotionMs = 800;
  let minCoverage = 75;
  let format: 'pretty' | 'json' | 'markdown' | 'sarif' = 'pretty';
  let showHelp = false;
  let startMcp = false;
  let initHook = false;
  let force = false;
  let domainBrief = false;
  let invariants = false;
  let lang: SupportedLang = 'es';
  let targetUrl: string | undefined;
  let diffBase: string | undefined;
  let invariantsConfig: string | undefined;
  let compliance: ComplianceProfile[] | undefined;

  const startIndex = argv[0] === 'audit-brief' ? 1 : 0;
  if (startIndex === 1) {
    domainBrief = true;
    slowMotionMs = 0;
  }

  for (let i = startIndex; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';
    if (arg === '--help' || arg === '-h') {
      showHelp = true;
    } else if (arg === '--mcp') {
      startMcp = true;
    } else if (arg === '--init-hook') {
      initHook = true;
    } else if (arg === '--force') {
      force = true;
    } else if (arg === '--domain-brief' || arg === '--logic-brief') {
      domainBrief = true;
      slowMotionMs = 0;
    } else if (arg === '--diff-base' && argv[i + 1]) {
      diffBase = argv[i + 1]?.trim();
      i += 1;
    } else if (arg === '--invariants') {
      invariants = true;
      slowMotionMs = 0;
    } else if (arg === '--invariants-config' && argv[i + 1]) {
      invariantsConfig = argv[i + 1]?.trim();
      i += 1;
    } else if (arg === '--lang' && argv[i + 1]) {
      lang = resolveLang(argv[i + 1]);
      i += 1;
    } else if (arg === '--fast') {
      slowMotionMs = 0;
    } else if (arg === '--json') {
      format = 'json';
      slowMotionMs = 0;
    } else if (arg === '--markdown' || arg === '--md') {
      format = 'markdown';
      slowMotionMs = 0;
    } else if (arg === '--sarif') {
      format = 'sarif';
      slowMotionMs = 0;
    } else if (arg === '--url' && argv[i + 1]) {
      targetUrl = argv[i + 1]?.trim();
      i += 1;
    } else if (arg === '--compliance' && argv[i + 1]) {
      const parsedProfiles = (argv[i + 1] ?? '')
        .split(',')
        .map((item) => item.trim().toLowerCase())
        .filter((item): item is ComplianceProfile =>
          VALID_COMPLIANCE_PROFILES.has(item as ComplianceProfile)
        );
      if (parsedProfiles.length > 0) {
        compliance = [...new Set([...(compliance ?? []), ...parsedProfiles])];
      }
      i += 1;
    } else if (arg === '--delay' && argv[i + 1]) {
      const parsed = Number(argv[i + 1]);
      if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 10_000) {
        slowMotionMs = parsed;
      }
      i += 1;
    } else if (arg === '--min-coverage' && argv[i + 1]) {
      const parsed = Number(argv[i + 1]);
      if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 100) {
        minCoverage = parsed;
      }
      i += 1;
    } else if (!arg.startsWith('-')) {
      repoPath = arg;
    }
  }

  return {
    repoPath,
    slowMotionMs,
    minCoverage,
    format,
    showHelp,
    startMcp,
    initHook,
    force,
    domainBrief,
    invariants,
    lang,
    ...(targetUrl ? { targetUrl } : {}),
    ...(diffBase ? { diffBase } : {}),
    ...(invariantsConfig ? { invariantsConfig } : {}),
    ...(compliance && compliance.length > 0 ? { compliance } : {})
  };
}
