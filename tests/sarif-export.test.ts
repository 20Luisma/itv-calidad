import { describe, expect, it } from 'vitest';
import { exportReportAsSarif, exportReportAsSarifJson } from '../src/application/ExportReportSarif.js';
import { STATION_CATALOG } from '../src/domain/catalog.js';
import { buildInspectionReport, createStationResult } from '../src/domain/report.js';
import type { RepoStack } from '../src/domain/types.js';
import { parseCliArgs } from '../src/interfaces/cli/parseArgs.js';

const MOCK_STACK: RepoStack = {
  repoPath: '/tmp/demo-repo',
  repoName: 'demo-repo',
  detectedStacks: ['node'],
  primaryStack: 'node',
  hasPackageJson: true,
  hasComposerJson: false,
  hasPythonProject: false,
  hasDotnetProject: false,
  hasGoProject: false,
  hasFlutterProject: false,
  hasTypeScript: true,
  hasPhpStan: false,
  hasPlaywright: false,
  hasAccessibilityTooling: false,
  packageScripts: {},
  composerScripts: {}
};

describe('Exportación SARIF 2.1.0 para GitHub Code Scanning (#20)', () => {
  it('genera SARIF 2.1.0 válido con reglas deduplicadas, niveles y physicalLocation normalizada', () => {
    const stations = [
      createStationResult({
        metadata: STATION_CATALOG['security-cves'],
        command: 'npm audit',
        status: 'fail',
        durationMs: 120,
        summary: 'Secreta expuesta',
        rawOutput: 'secret found',
        findings: [
          {
            severity: 'error',
            title: 'API Key hardcodeada',
            file: '.\\src\\config\\secrets.ts',
            line: 14,
            reason: 'Credencial en texto plano.',
            howToFix: 'Mover a variable de entorno.'
          },
          {
            severity: 'error',
            title: 'API Key hardcodeada',
            file: 'src/config/other.ts',
            line: 8,
            reason: 'Otra credencial.',
            howToFix: 'Mover a variable de entorno.'
          }
        ]
      }),
      createStationResult({
        metadata: STATION_CATALOG['accessibility-ui'],
        command: 'a11y',
        status: 'warn',
        durationMs: 40,
        summary: '1 aviso',
        rawOutput: '',
        findings: [
          {
            severity: 'warning',
            title: 'IconButton sin tooltip',
            file: 'lib/home.dart',
            line: 22,
            reason: 'Falta tooltip.',
            howToFix: 'Añadir tooltip.'
          },
          {
            severity: 'info',
            title: 'Nota general sin archivo',
            reason: 'Recomendación general.',
            howToFix: 'Aplicar buena práctica.'
          }
        ]
      })
    ];

    const startedAt = new Date('2026-11-28T22:00:00.000Z');
    const finishedAt = new Date('2026-11-28T22:00:00.160Z');
    const report = buildInspectionReport({
      id: 'sarif-test-1',
      stack: MOCK_STACK,
      stations,
      startedAt,
      finishedAt
    });

    const sarif = exportReportAsSarif(report, '1.7.0');
    expect(sarif.$schema).toBe('https://json.schemastore.org/sarif-2.1.0.json');
    expect(sarif.version).toBe('2.1.0');
    expect(sarif.runs).toHaveLength(1);

    const run = sarif.runs[0];
    expect(run.tool.driver.name).toBe('ITV Code Gate');
    expect(run.tool.driver.semanticVersion).toBe('1.7.0');
    // 2 findings share the exact same title in security-cves -> deduplicated to 3 rules total
    expect(run.tool.driver.rules).toHaveLength(3);
    expect(run.results).toHaveLength(4);

    expect(run.results[0]?.level).toBe('error');
    expect(run.results[0]?.locations?.[0]?.physicalLocation.artifactLocation.uri).toBe('src/config/secrets.ts');
    expect(run.results[0]?.locations?.[0]?.physicalLocation.region?.startLine).toBe(14);

    expect(run.results[2]?.level).toBe('warning');
    expect(run.results[3]?.level).toBe('note');
    expect(run.results[3]?.locations).toBeUndefined();

    const jsonStr = exportReportAsSarifJson(report, '1.7.0');
    expect(() => JSON.parse(jsonStr)).not.toThrow();
  });

  it('parseCliArgs soporta --sarif con slowMotionMs en 0', () => {
    const opts = parseCliArgs(['.', '--sarif'], '/tmp/default');
    expect(opts.format).toBe('sarif');
    expect(opts.slowMotionMs).toBe(0);
  });
});
