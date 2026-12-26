import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { formatDomainAuditBriefAsMarkdown } from '../src/application/FormatDomainAuditMarkdown.js';
import { prepareDomainAuditBrief } from '../src/application/PrepareDomainAuditBrief.js';
import type { CommandExecutor, CommandResult } from '../src/domain/types.js';
import { SafeCommandExecutor } from '../src/infrastructure/exec/SafeCommandExecutor.js';
import {
  classifyDomainFileRisks,
  extractNumericRadiusMeters
} from '../src/infrastructure/scanners/DomainRiskClassifier.js';
import { parseCliArgs } from '../src/interfaces/cli/parseArgs.js';
import {
  handleAuditDomainInvariantsPrompt,
  handlePrepareDomainInvariantAudit
} from '../src/interfaces/mcp/domainAuditHandlers.js';

const tempDirs: string[] = [];

async function makeTempRepo(prefix = 'itv-domain-audit-'): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function writeRepoFile(repoDir: string, relPath: string, content: string): Promise<void> {
  const fullPath = path.join(repoDir, relPath);
  await mkdir(path.dirname(fullPath), { recursive: true });
  await writeFile(fullPath, content, 'utf8');
}

function makeFakeExecutor(
  handler: (binary: string, args: readonly string[]) => Partial<CommandResult>
): CommandExecutor {
  return {
    async run(binary, args) {
      const custom = handler(binary, args);
      return {
        command: `${binary} ${args.join(' ')}`,
        exitCode: 0,
        stdout: '',
        stderr: '',
        durationMs: 1,
        timedOut: false,
        notFound: false,
        ...custom
      };
    }
  };
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0, tempDirs.length).map((dir) => rm(dir, { recursive: true, force: true }))
  );
});

describe('Domain Invariant Audit Brief (Issue #39)', () => {
  it('detects geospatial overlap double-counting for evaluateHuts (18 m radius) with 3-point synthetic fixture and stays read-only', async () => {
    const repo = await makeTempRepo();
    const hutSource = `
export function evaluateHuts(points: Array<{ id: string; distance: number }>) {
  const radius = 18;
  let total = 0;
  for (const point of points) {
    if (point.distance <= radius) {
      total += 1;
    }
  }
  return total;
}
`;
    await writeRepoFile(
      repo,
      'package.json',
      JSON.stringify({
        name: 'huts-demo',
        scripts: { test: 'vitest run' },
        devDependencies: { vitest: '^3.0.0' }
      })
    );
    await writeRepoFile(repo, 'src/domain/evaluateHuts.ts', hutSource);

    expect(extractNumericRadiusMeters(hutSource)).toBe(18);

    const brief = await prepareDomainAuditBrief({ repoPath: repo, lang: 'es' });
    expect(brief.schemaVersion).toBe('1.0.0');
    expect(brief.readOnly).toBe(true);
    expect(brief.testRunner.kind).toBe('vitest');
    expect(brief.testRunner.command).toBe('npx vitest run');
    expect(brief.summary.gitDiffFilesCount).toBe(0);

    const geoItem = brief.invariantsChecklist.find((i) => i.category === 'geospatial-proximity');
    const aggItem = brief.invariantsChecklist.find((i) => i.category === 'aggregation-double-count');
    expect(geoItem).toBeDefined();
    expect(aggItem).toBeDefined();
    expect(geoItem?.adversarialTestProposal).toContain('15 m');
    expect(geoItem?.adversarialTestProposal).toContain('20 m');
    expect(geoItem?.adversarialTestProposal).toContain('doble contabilización');
    expect(aggItem?.adversarialTestProposal).toContain('15 m');
    expect(aggItem?.adversarialTestProposal).toContain('20 m');

    const persisted = await readFile(path.join(repo, 'src/domain/evaluateHuts.ts'), 'utf8');
    expect(persisted).toBe(hutSource);
  });

  it('classifies all 5 deterministic risk categories and supports ES/EN output', () => {
    const content = `
export async function settleOrder(req: { params: { id: string } }, userId: string, divisor: number) {
  const radius = 50;
  const price = Math.round((100 / divisor) * 100) / 100;
  const when = new Date().toISOString();
  const record = await findById(req.params.id);
  const total = [1, 2].reduce((a, b) => a + b, 0);
  try {
    return { record, userId, radius, price, when, total: total ?? 0 };
  } catch (err) {}
}
`;
    const esRisks = classifyDomainFileRisks('src/services/order.ts', content, 'es');
    const enRisks = classifyDomainFileRisks('src/services/order.ts', content, 'en');

    const categories = esRisks.map((r) => r.category).sort();
    expect(categories).toEqual([
      'aggregation-double-count',
      'authorization-idor',
      'geospatial-proximity',
      'null-error-handling',
      'rounding-division-dates'
    ]);
    expect(esRisks.find((r) => r.category === 'rounding-division-dates')?.severity).toBe('high');
    expect(enRisks.find((r) => r.category === 'authorization-idor')?.invariantToAttack).toContain(
      'anti-IDOR'
    );
    expect(enRisks.find((r) => r.category === 'geospatial-proximity')?.syntheticTestProposal).toContain(
      '50 m'
    );
  });

  it('avoids false positives on imports, comments, path.join, and normal null/undefined types', () => {
    const cleanCode = `
import path from 'node:path';
import { something } from '../domain/types.js';
// comment mentioning a / b and ratio
export function label(a: string | null): string | undefined {
  return path.join(a ?? 'x', ['es', 'en'].join('/'));
}
`;
    expect(classifyDomainFileRisks('src/helper.ts', cleanCode, 'es')).toEqual([]);

    const realSql = 'SELECT * FROM orders LEFT JOIN items ON orders.id = items.order_id';
    const sqlRisks = classifyDomainFileRisks('src/repo.ts', realSql, 'es');
    expect(sqlRisks.find((r) => r.category === 'aggregation-double-count')?.signals).toContain(
      'sql-group-join'
    );

    const nonNull = 'export function getId(user?: { id: string }) { return user!.id; }';
    const nnRisks = classifyDomainFileRisks('src/user.ts', nonNull, 'es');
    expect(nnRisks.find((r) => r.category === 'null-error-handling')?.signals).toContain(
      'non-null-assertion'
    );
  });

  it('detects native test runners across Node (Jest), Python (pytest), PHP (phpunit), Go, and Flutter', async () => {
    const jestRepo = await makeTempRepo('itv-jest-');
    await writeRepoFile(
      jestRepo,
      'package.json',
      JSON.stringify({ scripts: { test: 'jest' }, devDependencies: { jest: '^29.0.0' } })
    );
    await writeRepoFile(jestRepo, 'src/services/calc.js', 'export const x = (a, b) => a / b;');
    const jestBrief = await prepareDomainAuditBrief({ repoPath: jestRepo });
    expect(jestBrief.testRunner.kind).toBe('jest');

    const pyRepo = await makeTempRepo('itv-py-');
    await writeRepoFile(pyRepo, 'pyproject.toml', '[tool.pytest.ini_options]\ntestpaths = ["tests"]\n');
    await writeRepoFile(pyRepo, 'domain/pricing.py', 'def calc(price, n):\n    return round(price / n, 2)\n');
    const pyBrief = await prepareDomainAuditBrief({ repoPath: pyRepo });
    expect(pyBrief.testRunner.kind).toBe('pytest');
    expect(pyBrief.testRunner.command).toBe('pytest -q');
    expect(pyBrief.files[0]?.source).toBe('domain-dir');

    const phpRepo = await makeTempRepo('itv-php-');
    await writeRepoFile(
      phpRepo,
      'composer.json',
      JSON.stringify({ 'require-dev': { 'phpunit/phpunit': '^11.0' } })
    );
    await writeRepoFile(phpRepo, 'usecases/Order.php', '<?php $id = $_GET["id"];');
    const phpBrief = await prepareDomainAuditBrief({ repoPath: phpRepo });
    expect(phpBrief.testRunner.kind).toBe('phpunit');
    expect(phpBrief.testRunner.command).toBe('vendor/bin/phpunit');
    expect(phpBrief.files[0]?.source).toBe('domain-dir');

    const goRepo = await makeTempRepo('itv-go-');
    await writeRepoFile(goRepo, 'go.mod', 'module example.com/demo\n\ngo 1.22\n');
    await writeRepoFile(goRepo, 'services/score.go', 'package services\nfunc Score() int { return 1 }\n');
    const goBrief = await prepareDomainAuditBrief({ repoPath: goRepo });
    expect(goBrief.testRunner.kind).toBe('go-test');
    expect(goBrief.testRunner.command).toBe('go test ./...');

    const flutterRepo = await makeTempRepo('itv-flutter-');
    await writeRepoFile(flutterRepo, 'pubspec.yaml', 'name: demo\ndependencies:\n  flutter:\n    sdk: flutter\n');
    await writeRepoFile(flutterRepo, 'lib/domain/item.dart', 'class Item { final int count = 0; }\n');
    const flutterBrief = await prepareDomainAuditBrief({ repoPath: flutterRepo });
    expect(flutterBrief.testRunner.kind).toBe('flutter-test');
    expect(flutterBrief.testRunner.command).toBe('flutter test');
  });

  it('prioritizes git diff files, enforces read limits, and rejects unsafe diffBase refs', async () => {
    const repo = await makeTempRepo();
    await writeRepoFile(repo, 'package.json', JSON.stringify({ scripts: { test: 'node --test' } }));
    await writeRepoFile(repo, 'src/a_changed.ts', 'export const count = (xs: number[]) => xs.reduce((a, b) => a + b, 0);');
    await writeRepoFile(repo, 'src/domain/b_big.ts', `export const big = "${'x'.repeat(3000)}";\n`);
    await writeRepoFile(repo, 'src/domain/c.ts', 'export const c = 1;');
    await writeRepoFile(repo, 'src/d.ts', 'export const d = 2;');
    await writeRepoFile(repo, 'src/e.ts', 'export const e = 3;');

    const fakeGit = makeFakeExecutor((binary, args) => {
      if (binary === 'git' && args.includes('main...HEAD')) {
        return { exitCode: 0, stdout: 'src/a_changed.ts\n' };
      }
      if (binary === 'git' && args.includes('HEAD')) {
        return { exitCode: 1, stdout: '' };
      }
      return { exitCode: 0, stdout: '' };
    });

    const brief = await prepareDomainAuditBrief({
      repoPath: repo,
      maxFiles: 2,
      maxBytesPerFile: 1024,
      diffBase: 'main',
      executor: fakeGit
    });

    expect(brief.testRunner.kind).toBe('node-test');
    expect(brief.limits.maxFiles).toBe(2);
    expect(brief.limits.filesInspected).toBe(2);
    expect(brief.limits.skippedByLimits).toBe(3);
    expect(brief.limits.filesTruncated).toBe(1);
    expect(brief.files.some((f) => f.relativePath === 'src/a_changed.ts' && f.source === 'git-diff')).toBe(true);
    expect(brief.files.some((f) => f.relativePath === 'src/domain/b_big.ts' && f.truncated)).toBe(true);
    expect(brief.summary.gitDiffFilesCount).toBe(1);

    await expect(
      prepareDomainAuditBrief({ repoPath: repo, diffBase: '--exec=rm' })
    ).rejects.toThrow(/diffBase/);
  });

  it('formats Markdown cleanly in ES and EN and handles MCP tool & prompt responses', async () => {
    const repo = await makeTempRepo();
    await writeRepoFile(
      repo,
      'src/domain/evaluateHuts.ts',
      'export const radius = 18; export function countNear(d: number[]) { return d.filter(x => x <= radius).length; }'
    );

    const esRes = await handlePrepareDomainInvariantAudit({
      repoPath: repo,
      lang: 'es',
      format: 'markdown'
    });
    expect(esRes.isError).toBeUndefined();
    expect(esRes.content[0]?.text).toContain('Entrada -> Esperado -> Obtenido -> Determinismo');
    expect(esRes.content[0]?.text).toContain('doble contabilización');
    expect(esRes.content[0]?.text).not.toMatch(/\b(podés|querés|tenés|pegá)\b/i);

    const enBrief = await prepareDomainAuditBrief({ repoPath: repo, lang: 'en' });
    const enMd = formatDomainAuditBriefAsMarkdown(enBrief);
    expect(enMd).toContain('# Domain Invariant Audit Brief');
    expect(enMd).toContain('Input -> Expected -> Actual -> Determinism');

    const jsonRes = await handlePrepareDomainInvariantAudit({ repoPath: repo, lang: 'en', format: 'json' });
    expect(JSON.parse(jsonRes.content[0]!.text).schemaVersion).toBe('1.0.0');
    expect(jsonRes.structuredContent?.readOnly).toBe(true);

    const errRes = await handlePrepareDomainInvariantAudit({ repoPath: '/path/does/not/exist-itv' });
    expect(errRes.isError).toBe(true);

    const promptEs = handleAuditDomainInvariantsPrompt({ repoPath: repo, lang: 'es' });
    expect(promptEs.messages[0]?.content.text).toContain('prepare_domain_invariant_audit');
    expect(promptEs.messages[0]?.content.text).toContain('Entrada -> Esperado -> Obtenido -> Determinismo');

    const promptEn = handleAuditDomainInvariantsPrompt({ lang: 'en' });
    expect(promptEn.messages[0]?.content.text).toContain('Input -> Expected -> Actual -> Determinism');
  });

  it('parses CLI flags/subcommand and executes --domain-brief --json end-to-end', async () => {
    const parsedSub = parseCliArgs(['audit-brief', '/tmp/proj', '--diff-base', 'main', '--json', '--lang', 'en'], '/cwd');
    expect(parsedSub.domainBrief).toBe(true);
    expect(parsedSub.repoPath).toBe('/tmp/proj');
    expect(parsedSub.diffBase).toBe('main');
    expect(parsedSub.format).toBe('json');
    expect(parsedSub.lang).toBe('en');

    const parsedAlias = parseCliArgs(['--logic-brief', '.'], '/cwd');
    expect(parsedAlias.domainBrief).toBe(true);
    expect(parsedAlias.slowMotionMs).toBe(0);

    const repo = await makeTempRepo('itv-cli-brief-');
    await writeRepoFile(
      repo,
      'src/domain/huts.ts',
      'export function evaluateHuts(ds: number[]) { const radius = 18; return ds.reduce((acc, d) => acc + (d <= radius ? 1 : 0), 0); }'
    );

    const executor = new SafeCommandExecutor();
    const res = await executor.run(
      'npx',
      ['tsx', 'src/interfaces/cli/index.ts', repo, '--domain-brief', '--json'],
      { cwd: process.cwd(), timeoutMs: 15_000 }
    );
    expect(res.exitCode).toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.schemaVersion).toBe('1.0.0');
    expect(parsed.readOnly).toBe(true);
    expect(parsed.summary.riskCategoriesDetected).toContain('geospatial-proximity');
  });
});
