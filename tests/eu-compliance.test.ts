import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { CommandExecutor, CommandResult, RepoStack } from '../src/domain/types.js';
import { loadRepoItvConfig } from '../src/infrastructure/config/loadRepoItvConfig.js';
import { scanEuCompliance } from '../src/infrastructure/scanners/EuComplianceScanner.js';
import { SecurityCvesStation } from '../src/infrastructure/stations/SecurityCvesStation.js';
import { parseCliArgs } from '../src/interfaces/cli/parseArgs.js';

const tempDirs: string[] = [];

async function makeTempRepo(files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'itv-eu-compliance-'));
  tempDirs.push(dir);
  for (const [relPath, content] of Object.entries(files)) {
    const full = path.join(dir, relPath);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, content, 'utf8');
  }
  return dir;
}

const noopExecutor: CommandExecutor = {
  async run(binary: string, args: readonly string[]): Promise<CommandResult> {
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

function makeStack(repoPath: string): RepoStack {
  return {
    repoPath,
    repoName: 'eu-demo',
    primaryStack: 'node',
    detectedStacks: ['node'],
    hasTypeScript: false,
    hasPackageJson: false,
    hasComposerJson: false,
    hasPythonProject: false,
    hasPlaywright: false,
    hasAccessibilityTooling: false,
    packageScripts: {},
    composerScripts: {}
  };
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('Perfil opt-in --compliance eu', () => {
  it('parsea --compliance eu y descarta valores desconocidos; por defecto viene desactivado', () => {
    const defaultOpts = parseCliArgs(['.', '--fast'], '/tmp');
    expect(defaultOpts.compliance).toBeUndefined();

    const euOpts = parseCliArgs(['.', '--compliance', 'EU,unknown'], '/tmp');
    expect(euOpts.compliance).toEqual(['eu']);
  });

  it('carga compliance desde itv.config.json y sanitiza perfiles no válidos', async () => {
    const dir = await makeTempRepo({
      'itv.config.json': JSON.stringify({ compliance: ['EU', 'invalid', 'eu'] })
    });
    const loaded = await loadRepoItvConfig(dir);
    expect(loaded.config.compliance).toEqual(['eu']);
  });

  it('no reporta hallazgos en un repositorio limpio sin trackers, PII, IA ni pasarelas', async () => {
    const dir = await makeTempRepo({
      'public/index.html': '<!doctype html><html lang="es"><body><h1>Hola</h1></body></html>',
      'src/app.js': 'export const sum = (a, b) => a + b;'
    });
    const res = await scanEuCompliance(dir);
    expect(res.findings).toHaveLength(0);
    expect(res.disclaimer).toContain('--compliance eu');
  });

  it('detecta trackers sin CMP, formularios PII sin privacidad, SDKs IA sin aviso y pagos sin aviso legal', async () => {
    const dir = await makeTempRepo({
      'package.json': JSON.stringify({
        dependencies: { openai: '^4.0.0', stripe: '^16.0.0' }
      }),
      'public/index.html': [
        '<!doctype html><html lang="es"><head>',
        '<script src="https://www.googletagmanager.com/gtag/js?id=G-123"></script>',
        '</head><body>',
        '<form action="/contact"><input type="email" name="email" /></form>',
        '</body></html>'
      ].join('\n')
    });

    const res = await scanEuCompliance(dir);
    const titles = res.findings.map((f) => f.title);

    expect(res.findings.every((f) => f.severity === 'warning')).toBe(true);
    expect(titles.some((t) => t.includes('[RGPD / ePrivacy]'))).toBe(true);
    expect(titles.some((t) => t.includes('[RGPD] Formulario con datos personales'))).toBe(true);
    expect(titles.some((t) => t.includes('[EU AI Act]'))).toBe(true);
    expect(titles.some((t) => t.includes('[LSSI-CE]'))).toBe(true);
  });

  it('no genera falsos positivos cuando existen CMP, política de privacidad, aviso IA y aviso legal', async () => {
    const dir = await makeTempRepo({
      'package.json': JSON.stringify({
        dependencies: { openai: '^4.0.0', stripe: '^16.0.0' }
      }),
      'public/index.html': [
        '<!doctype html><html lang="es"><head>',
        '<script src="https://www.googletagmanager.com/gtag/js?id=G-123"></script>',
        '<script src="/klaro-config.js"></script>',
        '</head><body>',
        '<p>Asistido por IA generativa.</p>',
        '<form><input type="email" name="email" /><a href="/privacidad">Política de Privacidad</a></form>',
        '<footer><a href="/aviso-legal">Aviso Legal</a></footer>',
        '</body></html>'
      ].join('\n')
    });

    const res = await scanEuCompliance(dir);
    expect(res.findings).toHaveLength(0);
  });

  it('ignora archivos de tests para evitar falsos positivos', async () => {
    const dir = await makeTempRepo({
      'public/index.html': '<!doctype html><html lang="es"><body><h1>App</h1></body></html>',
      'tests/analytics.test.ts': 'const url = "https://www.googletagmanager.com/gtag/js";'
    });
    const res = await scanEuCompliance(dir);
    expect(res.findings).toHaveLength(0);
  });

  it('en Estación 4 no corre si no se solicita y solo emite warn (nunca fail) cuando se activa --compliance eu', async () => {
    const dir = await makeTempRepo({
      '.gitignore': '.env\nnode_modules/\n',
      'public/index.html':
        '<!doctype html><html lang="es"><head><script src="https://www.googletagmanager.com/gtag/js?id=G-1"></script></head><body></body></html>'
    });
    const station = new SecurityCvesStation();

    const withoutEu = await station.run({
      repoPath: dir,
      stack: makeStack(dir),
      minCoverage: 75,
      commandTimeoutMs: 10_000,
      executor: noopExecutor
    });
    expect(withoutEu.findings.some((f) => f.title.includes('[RGPD'))).toBe(false);

    const withEu = await station.run({
      repoPath: dir,
      stack: makeStack(dir),
      minCoverage: 75,
      commandTimeoutMs: 10_000,
      executor: noopExecutor,
      compliance: ['eu']
    });
    expect(withEu.status).not.toBe('fail');
    expect(withEu.findings.some((f) => f.title.includes('[RGPD / ePrivacy]'))).toBe(true);
    expect(withEu.rawOutput).toContain('--compliance eu');
  });
});
