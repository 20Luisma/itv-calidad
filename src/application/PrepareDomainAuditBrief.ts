import path from 'node:path';
import {
  DOMAIN_AUDIT_SCHEMA_VERSION,
  type DomainAuditBrief,
  type DomainAuditFileBrief,
  type DomainAuditFileSource,
  type DomainInvariantChecklistItem,
  type DomainRiskCategory
} from '../domain/domainAudit.js';
import {
  buildDomainAuditReportTemplate,
  buildDomainAuditWorkflowSteps
} from '../domain/domainAuditTemplates.js';
import type { SupportedLang } from '../domain/i18n.js';
import type { CommandExecutor } from '../domain/types.js';
import { SafeCommandExecutor } from '../infrastructure/exec/SafeCommandExecutor.js';
import { walkRepoFiles } from '../infrastructure/fs/RepoFileWalker.js';
import { classifyDomainFileRisks } from '../infrastructure/scanners/DomainRiskClassifier.js';
import { detectRepoStack } from './DetectRepoStack.js';
import { detectTestRunner } from './DetectTestRunner.js';
import { suggestDataInvariantsDraft } from './SuggestDataInvariantsDraft.js';

export { detectTestRunner } from './DetectTestRunner.js';

export interface PrepareDomainAuditOptions {
  readonly repoPath: string;
  readonly lang?: SupportedLang;
  readonly maxFiles?: number;
  readonly maxBytesPerFile?: number;
  readonly diffBase?: string;
  readonly executor?: CommandExecutor;
}

const DEFAULT_MAX_FILES = 12;
const DEFAULT_MAX_BYTES_PER_FILE = 32_768;
const DIFF_BASE_SAFE_REGEX = /^[a-zA-Z0-9._/~^-]+$/;

const CODE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '.py',
  '.php',
  '.go',
  '.dart',
  '.cs'
]);

const TEST_FILE_REGEX =
  /(?:^|\/)(?:tests?|__tests__|e2e|spec)\/|(?:\.(?:test|spec|d)\.[^.]+|_test\.go)$|(?:^|\/)test_[^/]+\.py$/i;
const IGNORED_PATH_REGEX = /(?:^|\/)(?:node_modules|dist|build|vendor|coverage|\.git)\//i;
const CONFIG_FILE_REGEX = /(?:^|\/)[^/]*\.config\.[^/]+$/i;
const DOMAIN_DIR_REGEX =
  /(?:^|\/)(?:src\/)?(?:domain|application|usecases|use-cases|services|core|app\/Domain|app\/Services|lib\/domain)\//i;

const SOURCE_PRIORITY: Record<DomainAuditFileSource, number> = {
  'git-diff': 0,
  'domain-dir': 1,
  'fallback-code': 2
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function normalizeRelPath(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/^\.\//, '');
}

function isEligibleSourceFile(relativePath: string): boolean {
  const normalized = normalizeRelPath(relativePath);
  if (IGNORED_PATH_REGEX.test(normalized)) return false;
  if (TEST_FILE_REGEX.test(normalized)) return false;
  if (CONFIG_FILE_REGEX.test(normalized)) return false;
  return CODE_EXTENSIONS.has(path.extname(normalized).toLowerCase());
}

function splitOutputLines(stdout: string): string[] {
  return stdout
    .split(/\r?\n/)
    .map((line) => normalizeRelPath(line.trim()))
    .filter((line) => line.length > 0);
}

async function collectGitDiffFiles(
  repoPath: string,
  executor: CommandExecutor,
  diffBase?: string
): Promise<Set<string>> {
  const changed = new Set<string>();
  const runGit = (args: readonly string[]) =>
    executor.run('git', args, { cwd: repoPath, timeoutMs: 5_000 });

  if (diffBase) {
    const baseRes = await runGit(['diff', '--name-only', `${diffBase}...HEAD`]);
    if (baseRes.exitCode === 0 && !baseRes.timedOut) {
      for (const file of splitOutputLines(baseRes.stdout)) changed.add(file);
    }
  }

  const headRes = await runGit(['diff', '--name-only', 'HEAD']);
  if (headRes.exitCode === 0 && !headRes.timedOut) {
    for (const file of splitOutputLines(headRes.stdout)) changed.add(file);
    return changed;
  }

  if (!headRes.notFound && !headRes.timedOut) {
    const [cachedRes, workingRes] = await Promise.all([
      runGit(['diff', '--cached', '--name-only']),
      runGit(['diff', '--name-only'])
    ]);
    for (const res of [cachedRes, workingRes]) {
      if (res.exitCode === 0) {
        for (const file of splitOutputLines(res.stdout)) changed.add(file);
      }
    }
  }

  return changed;
}

function truncateUtf8(
  content: string,
  maxBytes: number
): { text: string; byteSize: number; truncated: boolean } {
  const buffer = Buffer.from(content, 'utf8');
  if (buffer.length <= maxBytes) {
    return { text: content, byteSize: buffer.length, truncated: false };
  }
  return {
    text: buffer.subarray(0, maxBytes).toString('utf8'),
    byteSize: buffer.length,
    truncated: true
  };
}

function buildChecklist(files: readonly DomainAuditFileBrief[]): DomainInvariantChecklistItem[] {
  const byCategory = new Map<
    DomainRiskCategory,
    { priority: 'high' | 'medium'; files: string[]; invariant: string; proposal: string }
  >();

  for (const file of files) {
    for (const risk of file.risks) {
      const existing = byCategory.get(risk.category);
      if (existing) {
        if (!existing.files.includes(file.relativePath)) {
          existing.files.push(file.relativePath);
        }
        if (risk.severity === 'high') {
          existing.priority = 'high';
        }
        if (risk.signals.includes('geospatial-overlap-double-count')) {
          existing.invariant = risk.invariantToAttack;
          existing.proposal = risk.syntheticTestProposal;
        }
      } else {
        byCategory.set(risk.category, {
          priority: risk.severity,
          files: [file.relativePath],
          invariant: risk.invariantToAttack,
          proposal: risk.syntheticTestProposal
        });
      }
    }
  }

  return [...byCategory.entries()]
    .map(([category, data]) => ({
      category,
      priority: data.priority,
      files: data.files,
      invariant: data.invariant,
      adversarialTestProposal: data.proposal
    }))
    .sort((a, b) => {
      if (a.priority !== b.priority) return a.priority === 'high' ? -1 : 1;
      return a.category.localeCompare(b.category);
    });
}

function compareFilePriority(a: DomainAuditFileBrief, b: DomainAuditFileBrief): number {
  const highA = a.risks.filter((r) => r.severity === 'high').length;
  const highB = b.risks.filter((r) => r.severity === 'high').length;
  if (highA !== highB) return highB - highA;
  if (a.risks.length !== b.risks.length) return b.risks.length - a.risks.length;
  if (SOURCE_PRIORITY[a.source] !== SOURCE_PRIORITY[b.source]) {
    return SOURCE_PRIORITY[a.source] - SOURCE_PRIORITY[b.source];
  }
  return a.relativePath.localeCompare(b.relativePath);
}

function resolveFileSource(
  relativePath: string,
  gitDiffSet: ReadonlySet<string>
): DomainAuditFileSource {
  if (gitDiffSet.has(relativePath)) return 'git-diff';
  if (DOMAIN_DIR_REGEX.test(relativePath)) return 'domain-dir';
  return 'fallback-code';
}

export async function prepareDomainAuditBrief(
  options: PrepareDomainAuditOptions
): Promise<DomainAuditBrief> {
  const lang: SupportedLang = options.lang ?? 'es';
  const maxFiles = clamp(options.maxFiles ?? DEFAULT_MAX_FILES, 1, 30);
  const maxBytesPerFile = clamp(options.maxBytesPerFile ?? DEFAULT_MAX_BYTES_PER_FILE, 1024, 131_072);
  const diffBase = options.diffBase?.trim();

  if (diffBase && !DIFF_BASE_SAFE_REGEX.test(diffBase)) {
    throw new Error(
      lang === 'en'
        ? `Invalid diffBase reference: ${diffBase}`
        : `Referencia diffBase inválida: ${diffBase}`
    );
  }

  const stack = await detectRepoStack(options.repoPath);
  const executor = options.executor ?? new SafeCommandExecutor();
  const [testRunner, gitDiffSet, walkedFiles] = await Promise.all([
    detectTestRunner(stack.repoPath, stack),
    collectGitDiffFiles(stack.repoPath, executor, diffBase),
    walkRepoFiles(stack.repoPath, CODE_EXTENSIONS, 300)
  ]);

  const candidates = walkedFiles
    .map((file) => {
      const relativePath = normalizeRelPath(file.relativePath);
      if (!isEligibleSourceFile(relativePath)) return null;
      return {
        relativePath,
        content: file.content,
        source: resolveFileSource(relativePath, gitDiffSet)
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => {
      if (SOURCE_PRIORITY[a.source] !== SOURCE_PRIORITY[b.source]) {
        return SOURCE_PRIORITY[a.source] - SOURCE_PRIORITY[b.source];
      }
      return a.relativePath.localeCompare(b.relativePath);
    });

  const selected = candidates.slice(0, maxFiles);
  let filesTruncated = 0;
  const inspectedFiles: DomainAuditFileBrief[] = selected.map((candidate) => {
    const sliced = truncateUtf8(candidate.content, maxBytesPerFile);
    if (sliced.truncated) filesTruncated += 1;
    const lineCount = candidate.content.length === 0 ? 0 : candidate.content.split(/\r?\n/).length;
    return {
      relativePath: candidate.relativePath,
      source: candidate.source,
      byteSize: sliced.byteSize,
      lineCount,
      truncated: sliced.truncated,
      risks: classifyDomainFileRisks(candidate.relativePath, sliced.text, lang)
    };
  });

  inspectedFiles.sort(compareFilePriority);
  const invariantsChecklist = buildChecklist(inspectedFiles);
  const totalRiskSignals = inspectedFiles.reduce(
    (acc, file) => acc + file.risks.reduce((sum, risk) => sum + risk.signals.length, 0),
    0
  );

  const suggestedInvariantsDraft = await suggestDataInvariantsDraft(
    stack.repoPath,
    inspectedFiles
  );

  return {
    schemaVersion: DOMAIN_AUDIT_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    lang,
    readOnly: true,
    repoName: stack.repoName,
    repoPath: stack.repoPath,
    primaryStack: stack.primaryStack,
    detectedStacks: stack.detectedStacks,
    ...(stack.gitBranch !== undefined ? { gitBranch: stack.gitBranch } : {}),
    ...(diffBase ? { diffBase } : {}),
    testRunner,
    limits: {
      maxFiles,
      maxBytesPerFile,
      filesInspected: inspectedFiles.length,
      filesTruncated,
      skippedByLimits: Math.max(0, candidates.length - selected.length)
    },
    summary: {
      prioritizedFilesCount: inspectedFiles.length,
      gitDiffFilesCount: inspectedFiles.filter((file) => file.source === 'git-diff').length,
      riskCategoriesDetected: invariantsChecklist.map((item) => item.category),
      totalRiskSignals
    },
    files: inspectedFiles,
    invariantsChecklist,
    reportTemplate: buildDomainAuditReportTemplate(lang),
    agentWorkflowSteps: buildDomainAuditWorkflowSteps(lang, testRunner.command),
    ...(suggestedInvariantsDraft ? { suggestedInvariantsDraft } : {})
  };
}
