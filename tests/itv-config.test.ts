import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { RunItvInspection } from '../src/application/RunItvInspection.js';
import { STATION_CATALOG } from '../src/domain/catalog.js';
import { createStationResult } from '../src/domain/report.js';
import type { CommandExecutor, RepoStack, StationContext, StationRunner } from '../src/domain/types.js';
import { loadRepoItvConfig } from '../src/infrastructure/config/loadRepoItvConfig.js';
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
        skipStations: ['e2e-browser', 'invalid-station', 'e2e-browser']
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
      skipStations: ['e2e-browser']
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
