import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { RunItvInspection } from '../src/application/RunItvInspection.js';
import { STATION_CATALOG } from '../src/domain/catalog.js';
import { createStationResult } from '../src/domain/report.js';
import type { CommandExecutor, RepoStack, StationContext, StationRunner } from '../src/domain/types.js';
import { loadRepoItvConfig } from '../src/infrastructure/config/loadRepoItvConfig.js';
import { SafeCommandExecutor } from '../src/infrastructure/exec/SafeCommandExecutor.js';
import { E2eBrowserStation } from '../src/infrastructure/stations/E2eBrowserStation.js';

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

const dummyExecutor: CommandExecutor = {
  async run(binary, args) {
    return {
      command: `${binary} ${args.join(' ')}`.trim(),
      exitCode: 0,
      stdout: '',
      stderr: '',
      durationMs: 1,
      timedOut: false,
      notFound: false
    };
  }
};

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

describe('Configuración declarativa itv.config.json / .itvrc.json (#22)', () => {
  it('carga itv.config.json con validación estricta de campos', async () => {
    const dir = await makeTempDir('itv-cfg-');
    await writeFile(
      path.join(dir, 'itv.config.json'),
      JSON.stringify({
        minCoverage: 85,
        commandTimeoutMs: 60_000,
        targetUrl: 'http://127.0.0.1:4173',
        lang: 'en',
        skipStations: ['e2e-browser', 'invalid-station', 'e2e-browser'],
        failOnSkipReasons: ['TOOL_NOT_FOUND', 'invalid', 42, 'TOOL_NOT_FOUND']
      }),
      'utf8'
    );

    const loaded = await loadRepoItvConfig(dir);
    expect(loaded.sourceFile).toBe('itv.config.json');
    expect(loaded.config).toEqual({
      minCoverage: 85,
      commandTimeoutMs: 60_000,
      targetUrl: 'http://127.0.0.1:4173',
      lang: 'en',
      skipStations: ['e2e-browser'],
      failOnSkipReasons: ['TOOL_NOT_FOUND']
    });
  });

  it('usa .itvrc.json como fallback e ignora JSON corrupto sin romper la inspección', async () => {
    const dirFallback = await makeTempDir('itv-rc-');
    await writeFile(path.join(dirFallback, '.itvrc.json'), JSON.stringify({ minCoverage: 90 }), 'utf8');
    const rc = await loadRepoItvConfig(dirFallback);
    expect(rc.sourceFile).toBe('.itvrc.json');
    expect(rc.config.minCoverage).toBe(90);

    const dirCorrupt = await makeTempDir('itv-corrupt-');
    await writeFile(path.join(dirCorrupt, 'itv.config.json'), '{ invalid json', 'utf8');
    const corrupt = await loadRepoItvConfig(dirCorrupt);
    expect(corrupt.config).toEqual({});
  });

  it('RunItvInspection aplica minCoverage y skipStations desde itv.config.json y respeta overrides explícitos', async () => {
    const dir = await makeTempDir('itv-run-cfg-');
    await writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'demo' }), 'utf8');
    await writeFile(
      path.join(dir, 'itv.config.json'),
      JSON.stringify({ minCoverage: 88, skipStations: ['e2e-browser'] }),
      'utf8'
    );

    let capturedMinCoverage = 0;
    let e2eRan = false;

    const stations: StationRunner[] = [
      {
        metadata: STATION_CATALOG['tests-coverage'],
        async run(ctx: StationContext) {
          capturedMinCoverage = ctx.minCoverage;
          return createStationResult({
            metadata: STATION_CATALOG['tests-coverage'],
            command: 'vitest',
            status: 'pass',
            durationMs: 5,
            summary: 'OK',
            rawOutput: ''
          });
        }
      },
      {
        metadata: STATION_CATALOG['e2e-browser'],
        async run() {
          e2eRan = true;
          return createStationResult({
            metadata: STATION_CATALOG['e2e-browser'],
            command: 'playwright',
            status: 'pass',
            durationMs: 5,
            summary: 'OK',
            rawOutput: ''
          });
        }
      }
    ];

    const runner = new RunItvInspection(stations, dummyExecutor);
    const report = await runner.execute({ repoPath: dir, slowMotionMs: 0 });

    expect(report.schemaVersion).toBe('1.0.0');
    expect(report.blocksPush).toBe(false);
    expect(report.blockingSkips).toBeUndefined();
    expect(capturedMinCoverage).toBe(88);
    expect(e2eRan).toBe(false);
    expect(report.stations[0]?.skipReasonCode).toBeUndefined();
    expect(report.stations[1]?.status).toBe('skipped');
    expect(report.stations[1]?.skipReasonCode).toBe('CONFIG_SKIPPED');
    expect(report.stations[1]?.summary).toContain('itv.config.json');

    // Override explícito gana sobre itv.config.json
    await runner.execute({ repoPath: dir, slowMotionMs: 0, minCoverage: 60 });
    expect(capturedMinCoverage).toBe(60);
  });

  it('emite skipReasonCode estable en estaciones omitidas y lo omite cuando status != skipped (#32)', async () => {
    const dir = await makeTempDir('itv-skip-codes-');
    const e2e = new E2eBrowserStation();

    const makeStack = (primaryStack: RepoStack['primaryStack']): RepoStack => ({
      repoPath: dir,
      repoName: 'demo',
      primaryStack,
      detectedStacks: [primaryStack],
      hasTypeScript: false,
      hasPackageJson: primaryStack === 'node',
      hasComposerJson: false,
      hasPythonProject: false,
      hasFlutterProject: primaryStack === 'flutter',
      hasPlaywright: false,
      hasAccessibilityTooling: false,
      packageScripts: {},
      composerScripts: {}
    });

    const nodeRes = await e2e.run({
      repoPath: dir,
      stack: makeStack('node'),
      minCoverage: 75,
      commandTimeoutMs: 5000,
      executor: dummyExecutor
    });
    expect(nodeRes.status).toBe('skipped');
    expect(nodeRes.skipReasonCode).toBe('NO_SUITE_CONFIGURED');

    const flutterRes = await e2e.run({
      repoPath: dir,
      stack: makeStack('flutter'),
      minCoverage: 75,
      commandTimeoutMs: 5000,
      executor: dummyExecutor
    });
    expect(flutterRes.status).toBe('skipped');
    expect(flutterRes.skipReasonCode).toBe('NOT_APPLICABLE_STACK');

    const passWithCode = createStationResult({
      metadata: STATION_CATALOG['e2e-browser'],
      command: 'playwright',
      status: 'pass',
      skipReasonCode: 'CONFIG_SKIPPED',
      durationMs: 10,
      summary: 'OK',
      rawOutput: ''
    });
    expect(passWithCode.skipReasonCode).toBeUndefined();
  });
});

describe('Política failOnSkipReasons (#34)', () => {
  it('no mezcla la política del archivo principal con la de reserva', async () => {
    const dir = await makeTempDir('itv-precedence-');
    const primary = path.join(dir, 'itv.config.json');
    await writeFile(primary, JSON.stringify({ failOnSkipReasons: [] }));
    await writeFile(path.join(dir, '.itvrc.json'), JSON.stringify({ failOnSkipReasons: ['CONFIG_SKIPPED'] }));
    const first = await loadRepoItvConfig(dir);
    expect(first.sourceFile).toBe('itv.config.json');
    expect(first.config.failOnSkipReasons ?? []).toEqual([]);

    await writeFile(primary, '{');
    const fallback = await loadRepoItvConfig(dir);
    expect(fallback.sourceFile).toBe('.itvrc.json');
    expect(fallback.config.failOnSkipReasons).toEqual(['CONFIG_SKIPPED']);
  });

  const configured: StationRunner = {
    metadata: STATION_CATALOG['static-types'],
    async run() {
      throw new Error('skipStations debe omitir esta estación');
    }
  };
  const missingTool: StationRunner = {
    metadata: STATION_CATALOG['e2e-browser'],
    async run() {
      return createStationResult({
        metadata: this.metadata,
        command: 'playwright',
        status: 'skipped',
        skipReasonCode: 'TOOL_NOT_FOUND',
        durationMs: 0,
        summary: 'Falta Playwright',
        rawOutput: ''
      });
    }
  };

  async function inspect(stations: StationRunner[], failOnSkipReasons: unknown) {
    const dir = await makeTempDir('itv-policy-');
    await writeFile(
      path.join(dir, '.itvrc.json'),
      JSON.stringify({ skipStations: ['static-types'], failOnSkipReasons })
    );
    return new RunItvInspection(stations, dummyExecutor).execute({ repoPath: dir, slowMotionMs: 0 });
  }

  it.each([
    { order: 'config → herramienta', stations: [configured, missingTool] },
    { order: 'herramienta → config', stations: [missingTool, configured] }
  ])('bloquea solo por TOOL_NOT_FOUND en orden $order', async ({ stations }) => {
    const report = await inspect(stations, ['TOOL_NOT_FOUND']);
    expect(report.verdict).toBe('DESFAVORABLE');
    expect(report.blocksPush).toBe(true);
    expect(report.blockingSkips).toEqual([
      { stationId: 'e2e-browser', skipReasonCode: 'TOOL_NOT_FOUND' }
    ]);
    expect(report.summary).toMatchObject({ skipped: 2, failed: 0 });
    expect(report.scope?.evaluatedStations).toBe(0);
  });

  it('informa de todas las coincidencias sin duplicarlas', async () => {
    const report = await inspect([configured, missingTool], [
      'CONFIG_SKIPPED', 'TOOL_NOT_FOUND', 'CONFIG_SKIPPED'
    ]);
    expect(report.blockingSkips).toEqual([
      { stationId: 'static-types', skipReasonCode: 'CONFIG_SKIPPED' },
      { stationId: 'e2e-browser', skipReasonCode: 'TOOL_NOT_FOUND' }
    ]);
  });

  it.each([
    { policy: undefined },
    { policy: [] },
    { policy: ['NO_SUITE_CONFIGURED'] },
    { policy: ['invalid'] },
    { policy: 'TOOL_NOT_FOUND' }
  ])('no bloquea sin coincidencia válida ($policy)', async ({ policy }) => {
    const report = await inspect([configured, missingTool], policy);
    expect(report.verdict).toBe('APTO');
    expect(report.blocksPush).toBe(false);
    expect(report.blockingSkips).toBeUndefined();
  });
});

describe('CLI · failOnSkipReasons', () => {
  const reason = 'failOnSkipReasons: static-types (CONFIG_SKIPPED)';

  async function runCli(flags: string[], policy: string[] = ['CONFIG_SKIPPED']) {
    const dir = await makeTempDir('itv-cli-policy-');
    await writeFile(
      path.join(dir, 'itv.config.json'),
      JSON.stringify({ skipStations: ['static-types'], failOnSkipReasons: policy })
    );
    return new SafeCommandExecutor().run(
      process.execPath,
      ['--import', 'tsx', 'src/interfaces/cli/index.ts', dir, '--fast', ...flags],
      { cwd: process.cwd(), timeoutMs: 20_000 }
    );
  }

  it('explica el bloqueo en texto y devuelve 1', async () => {
    const result = await runCli([]);
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain(reason);
  });

  it('devuelve 1 con JSON válido, versionado y sin mensajes adicionales', async () => {
    const result = await runCli(['--json']);
    expect(result.exitCode).toBe(1);
    const report = JSON.parse(result.stdout);
    expect(report).toMatchObject({
      schemaVersion: '1.0.0', verdict: 'DESFAVORABLE', blocksPush: true, summary: { failed: 0 }
    });
    expect(report.blockingSkips).toEqual([
      { stationId: 'static-types', skipReasonCode: 'CONFIG_SKIPPED' }
    ]);
  });

  it('mantiene SARIF válido y explica el código 1 por stderr', async () => {
    const result = await runCli(['--sarif']);
    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout).version).toBe('2.1.0');
    expect(result.stderr).toContain(reason);
  });

  it('devuelve 0 si no hay coincidencias', async () => {
    const result = await runCli(['--json'], ['TOOL_NOT_FOUND']);
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).not.toHaveProperty('blockingSkips');
  });
});
