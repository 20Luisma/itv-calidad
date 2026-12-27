import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { exportReportAsMarkdown } from '../src/application/ExportReportMarkdown.js';
import { exportReportAsSarif } from '../src/application/ExportReportSarif.js';
import { prepareDomainAuditBrief } from '../src/application/PrepareDomainAuditBrief.js';
import {
  parseSafeCustomCommand,
  runDataInvariantsAudit
} from '../src/application/RunDataInvariantsAudit.js';
import { RunItvInspection } from '../src/application/RunItvInspection.js';
import { STATION_CATALOG } from '../src/domain/catalog.js';
import type { DataInvariantsConfig } from '../src/domain/dataInvariants.js';
import { createStationResult } from '../src/domain/report.js';
import { evaluateSafeBooleanExpression } from '../src/domain/safeExpression.js';
import type { CommandExecutor, CommandResult, StationRunner } from '../src/domain/types.js';
import { resolveSafeRepoPath } from '../src/infrastructure/config/loadDataInvariantsConfig.js';
import { SafeCommandExecutor } from '../src/infrastructure/exec/SafeCommandExecutor.js';
import { parseCliArgs } from '../src/interfaces/cli/parseArgs.js';
import { handleAuditDataInvariants } from '../src/interfaces/mcp/dataInvariantsHandlers.js';

const tempDirs: string[] = [];

async function makeTempRepo(prefix = 'itv-invariants-'): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function writeRepoFile(repoDir: string, relPath: string, content: string): Promise<void> {
  const fullPath = path.join(repoDir, relPath);
  await mkdir(path.dirname(fullPath), { recursive: true });
  await writeFile(fullPath, content, 'utf8');
}

function makePassStations(): StationRunner[] {
  return Object.values(STATION_CATALOG)
    .sort((a, b) => a.order - b.order)
    .map((meta) => ({
      metadata: meta,
      run: async () =>
        createStationResult({
          metadata: meta,
          command: 'ok',
          status: 'pass',
          durationMs: 1,
          summary: 'OK',
          rawOutput: ''
        })
    }));
}

function makeFakeExecutor(
  handler: (binary: string, args: readonly string[]) => Partial<CommandResult>
): CommandExecutor {
  return {
    async run(binary, args) {
      return {
        command: `${binary} ${args.join(' ')}`,
        exitCode: 0,
        stdout: '',
        stderr: '',
        durationMs: 1,
        timedOut: false,
        notFound: false,
        ...handler(binary, args)
      };
    }
  };
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0, tempDirs.length).map((dir) => rm(dir, { recursive: true, force: true }))
  );
});

describe('Declarative Data Invariants Engine (Issue #41)', () => {
  it('validates e-commerce fixture across foreign_key, sum_equals, expression, range, enum, and unique rules', async () => {
    const repo = await makeTempRepo('itv-ecom-');
    await writeRepoFile(
      repo,
      'data/customers.json',
      JSON.stringify([{ id: 'c1' }, { id: 'c2' }])
    );
    await writeRepoFile(
      repo,
      'data/orders.json',
      JSON.stringify({
        data: {
          orders: [
            { id: 'o1', customerId: 'c1', subtotal: 100, tax: 21, total: 121, discount: 10, netTotal: 111, status: 'paid' },
            { id: 'o1', customerId: 'c999', subtotal: 50, tax: 10, total: 99, discount: 0, netTotal: 50, status: 'ghost' },
            { id: 'o3', customerId: 'c2', subtotal: -5, tax: 0, total: -5, discount: 0, netTotal: -5, status: 'paid' }
          ]
        }
      })
    );
    const config: DataInvariantsConfig = {
      schemaVersion: '1.0.0',
      datasets: {
        customers: { path: 'data/customers.json' },
        orders: { path: 'data/orders.json', recordsPath: 'data.orders' }
      },
      rules: [
        { id: 'fk-customer', type: 'foreign_key', dataset: 'orders', field: 'customerId', targetDataset: 'customers', targetField: 'id' },
        { id: 'sum-total', type: 'sum_equals', dataset: 'orders', fields: ['subtotal', 'tax'], totalField: 'total', tolerance: 0.01 },
        { id: 'expr-net', type: 'expression', dataset: 'orders', expression: '(subtotal + tax) - discount === netTotal', tolerance: 0.01 },
        { id: 'range-subtotal', type: 'range', dataset: 'orders', field: 'subtotal', min: 0 },
        { id: 'enum-status', type: 'enum', dataset: 'orders', allowed: ['pending', 'paid', 'cancelled'], field: 'status' },
        { id: 'unique-id', type: 'unique', dataset: 'orders', field: 'id' }
      ]
    };
    await writeRepoFile(repo, 'itv.invariants.json', JSON.stringify(config, null, 2));

    const report = await runDataInvariantsAudit({ repoPath: repo, lang: 'en' });
    expect(report.status).toBe('fail');
    expect(report.blocksPush).toBe(true);
    expect(report.summary.datasetsLoaded).toBe(2);
    expect(report.summary.totalRecords).toBe(5);
    expect(report.summary.errors).toBe(6);
    expect(report.rules.find((r) => r.id === 'fk-customer')?.violationCount).toBe(1);
    expect(report.rules.find((r) => r.id === 'unique-id')?.violationCount).toBe(1);
    expect(report.findings.every((f) => f.severity === 'error')).toBe(true);
  });

  it('validates open-data NDJSON fixture with string_hygiene and group_outlier (including MAD === 0) as non-blocking warnings', async () => {
    const repo = await makeTempRepo('itv-opendata-');
    const ndjson = [
      { id: 1, district: 'Eixample', price: 1500, title: 'Piso luminoso' },
      { id: 2, district: 'Eixample', price: 1500, title: 'Piso tranquilo' },
      { id: 3, district: 'Eixample', price: 1500, title: 'Atico reforma' },
      { id: 4, district: 'Eixample', price: 1500, title: 'Estudio exterior' },
      { id: 5, district: 'Eixample', price: 9500, title: 'Piso  centro %% undefined' }
    ]
      .map((row) => JSON.stringify(row))
      .join('\n');
    await writeRepoFile(repo, 'data/listings.ndjson', ndjson);
    const config: DataInvariantsConfig = {
      schemaVersion: '1.0.0',
      datasets: { listings: { path: 'data/listings.ndjson', format: 'ndjson' } },
      rules: [
        { id: 'hygiene-title', type: 'string_hygiene', dataset: 'listings', fields: ['title'], severity: 'warn' },
        { id: 'outlier-price', type: 'group_outlier', dataset: 'listings', groupBy: 'district', field: 'price', minGroupSize: 4, severity: 'warn' }
      ]
    };
    await writeRepoFile(repo, 'itv.invariants.json', JSON.stringify(config, null, 2));

    const report = await runDataInvariantsAudit({ repoPath: repo, lang: 'es' });
    expect(report.status).toBe('warn');
    expect(report.blocksPush).toBe(false);
    expect(report.summary.warnings).toBe(2);
    expect(report.summary.errors).toBe(0);
    expect(report.rules.find((r) => r.id === 'outlier-price')?.violationCount).toBe(1);
    expect(report.rules.find((r) => r.id === 'hygiene-title')?.violationCount).toBe(1);
  });

  it('evaluates safe arithmetic expressions and blocks injection and division by zero', () => {
    expect(
      evaluateSafeBooleanExpression('first_choice + others === total', { first_choice: 60, others: 40, total: 100 })
    ).toMatchObject({ ok: true, passed: true });
    expect(
      evaluateSafeBooleanExpression('(a - b) / c >= 2', { a: 10, b: 2, c: 4 })
    ).toMatchObject({ ok: true, passed: true });
    expect(evaluateSafeBooleanExpression('a / b === 1', { a: 10, b: 0 }).ok).toBe(false);
    expect(evaluateSafeBooleanExpression('process.exit(1) === 0', {}).ok).toBe(false);
    expect(evaluateSafeBooleanExpression('eval("1") === 1', {}).ok).toBe(false);
  });

  it('rejects path traversal and unsafe shell metacharacters, and runs customCommand / test:invariants safely', async () => {
    expect(() => resolveSafeRepoPath('/tmp/repo', '../etc/passwd')).toThrow(/escapes/i);
    expect(() => resolveSafeRepoPath('/tmp/repo', '/etc/passwd')).toThrow(/Invalid relative/i);
    expect(() => parseSafeCustomCommand('echo ok; rm -rf /')).toThrow(/metacharacters/i);

    const repo = await makeTempRepo('itv-custom-');
    await writeRepoFile(
      repo,
      'package.json',
      JSON.stringify({ scripts: { 'test:invariants': 'node check.js' } })
    );
    const fakePass = makeFakeExecutor(() => ({ exitCode: 0, stdout: 'OK' }));
    const passReport = await runDataInvariantsAudit({ repoPath: repo, executor: fakePass, lang: 'en' });
    expect(passReport.status).toBe('pass');
    expect(passReport.customCommand?.command).toBe('npm run test:invariants');

    const fakeFail = makeFakeExecutor(() => ({ exitCode: 1, stderr: 'Invariant failed' }));
    const failReport = await runDataInvariantsAudit({ repoPath: repo, executor: fakeFail, lang: 'es' });
    expect(failReport.status).toBe('fail');
    expect(failReport.blocksPush).toBe(true);
    expect(failReport.findings[0]?.title).toContain('customCommand');
  });

  it('preserves full backwards compatibility when itv.invariants.json is absent and integrates with run_itv, Markdown, and SARIF', async () => {
    const cleanRepo = await makeTempRepo('itv-compat-');
    await writeRepoFile(cleanRepo, 'package.json', JSON.stringify({ name: 'clean' }));
    const runner = new RunItvInspection(makePassStations(), makeFakeExecutor(() => ({ exitCode: 0 })));

    const cleanReport = await runner.execute({ repoPath: cleanRepo, slowMotionMs: 0 });
    expect(cleanReport.dataInvariants).toBeUndefined();
    expect(cleanReport.verdict).toBe('APTO');

    const invRepo = await makeTempRepo('itv-integ-');
    await writeRepoFile(invRepo, 'package.json', JSON.stringify({ name: 'inv-app' }));
    await writeRepoFile(invRepo, 'data/items.json', JSON.stringify([{ id: 1, qty: -3 }]));
    await writeRepoFile(
      invRepo,
      'itv.invariants.json',
      JSON.stringify({
        schemaVersion: '1.0.0',
        datasets: { items: { path: 'data/items.json' } },
        rules: [{ id: 'qty-positive', type: 'range', dataset: 'items', field: 'qty', min: 0 }]
      })
    );

    const failReport = await runner.execute({ repoPath: invRepo, slowMotionMs: 0 });
    expect(failReport.verdict).toBe('DESFAVORABLE');
    expect(failReport.blocksPush).toBe(true);
    expect(failReport.dataInvariants?.summary.errors).toBe(1);

    const md = exportReportAsMarkdown(failReport, 'es');
    expect(md).toContain('Informe de Invariantes de Datos y Negocio');
    expect(md).toContain('qty-positive');

    const sarif = exportReportAsSarif(failReport);
    expect(
      sarif.runs[0]?.results.some((r) => r.ruleId.startsWith('itv/data-invariants/'))
    ).toBe(true);
  });

  it('exposes MCP tool audit_data_invariants, CLI --invariants, and draft suggestion bridge with #39', async () => {
    const repo = await makeTempRepo('itv-mcp-inv-');
    await writeRepoFile(repo, 'src/domain/orders.ts', 'export const calc = (a: number, b: number) => Math.round(a + b);');
    await writeRepoFile(repo, 'data/orders.json', JSON.stringify([{ id: 'o1', total: 10 }, { id: 'o2', total: 20 }]));

    const brief = await prepareDomainAuditBrief({ repoPath: repo, lang: 'es' });
    expect(brief.suggestedInvariantsDraft?.hasExistingConfig).toBe(false);
    expect(brief.suggestedInvariantsDraft?.candidateDataFiles).toContain('data/orders.json');
    expect(brief.suggestedInvariantsDraft?.draftConfig.rules.length).toBeGreaterThanOrEqual(2);

    const errRes = await handleAuditDataInvariants({ repoPath: repo, lang: 'en' });
    expect(errRes.isError).toBe(true);

    await writeRepoFile(
      repo,
      'itv.invariants.json',
      JSON.stringify({
        schemaVersion: '1.0.0',
        datasets: { orders: { path: 'data/orders.json' } },
        rules: [{ id: 'uniq-order', type: 'unique', dataset: 'orders', field: 'id' }]
      })
    );

    const mcpMd = await handleAuditDataInvariants({ repoPath: repo, lang: 'en', format: 'markdown' });
    expect(mcpMd.isError).toBeUndefined();
    expect(mcpMd.content[0]?.text).toContain('# Data & Business Invariants Report');
    expect(mcpMd.structuredContent?.status).toBe('pass');

    const cliOpts = parseCliArgs(['--invariants', '--invariants-config', 'custom.json', '--json', '.'], '/cwd');
    expect(cliOpts.invariants).toBe(true);
    expect(cliOpts.invariantsConfig).toBe('custom.json');
    expect(cliOpts.format).toBe('json');

    const cliExec = new SafeCommandExecutor();
    const cliRun = await cliExec.run(
      'npx',
      ['tsx', 'src/interfaces/cli/index.ts', repo, '--invariants', '--json'],
      { cwd: process.cwd(), timeoutMs: 15_000 }
    );
    expect(cliRun.exitCode).toBe(0);
    expect(JSON.parse(cliRun.stdout).status).toBe('pass');
  });
});
