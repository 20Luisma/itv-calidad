import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CommandExecutor, RepoStack, StationContext } from '../src/domain/types.js';
import { E2eBrowserStation } from '../src/infrastructure/stations/E2eBrowserStation.js';
import { TestsCoverageStation } from '../src/infrastructure/stations/TestsCoverageStation.js';

const ROOT = process.cwd();

function makeMockContext(stderr: string): StationContext {
  const stack: RepoStack = {
    repoName: 'demo',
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
    hasPlaywright: true,
    hasAccessibilityTooling: false,
    packageScripts: { 'test:coverage': 'vitest run --coverage', 'test:e2e': 'playwright test' },
    composerScripts: {}
  };
  const executor: CommandExecutor = {
    async run(binary, args) {
      return {
        command: `${binary} ${args.join(' ')}`.trim(),
        exitCode: 1,
        stdout: '',
        stderr,
        durationMs: 10,
        timedOut: false,
        notFound: false
      };
    }
  };
  return { repoPath: ROOT, stack, executor, minCoverage: 75, commandTimeoutMs: 5000 };
}

describe('Empaquetado Docker y publicación GHCR (#14)', () => {
  it('Dockerfile usa build multi-stage, usuario no-root (USER node) y etiqueta OCI del repo', async () => {
    const dockerfile = await readFile(path.join(ROOT, 'Dockerfile'), 'utf8');
    expect(dockerfile).toMatch(/FROM\s+node:22-alpine\s+AS\s+builder/);
    expect(dockerfile).toMatch(/FROM\s+node:22-alpine\s+AS\s+runtime/);
    expect(dockerfile).toMatch(/USER\s+node/);
    expect(dockerfile).toContain('org.opencontainers.image.source="https://github.com/20Luisma/itv-calidad"');
    expect(dockerfile).toContain('ENTRYPOINT ["node", "/app/dist/interfaces/cli/index.js"]');
  });

  it('.dockerignore excluye secretos, node_modules y artefactos locales', async () => {
    const dockerignore = await readFile(path.join(ROOT, '.dockerignore'), 'utf8');
    expect(dockerignore).toContain('.env');
    expect(dockerignore).toContain('node_modules');
    expect(dockerignore).toContain('dist');
    expect(dockerignore).toContain('memory_backups');
  });

  it('workflow docker.yml publica en ghcr.io/20luisma/itv-calidad solo fuera de pull_request', async () => {
    const workflow = await readFile(path.join(ROOT, '.github/workflows/docker.yml'), 'utf8');
    expect(workflow).toContain('packages: write');
    expect(workflow).toContain('ghcr.io/20luisma/itv-calidad');
    expect(workflow).toContain('platforms: linux/amd64,linux/arm64');
    expect(workflow).toContain("if: github.event_name != 'pull_request'");
    expect(workflow).toContain('docker run --rm -v "$PWD":/repo:ro');
  });

  it('Estación 3 devuelve warn (no fail) ante incompatibilidad de binarios nativos en Docker', async () => {
    const ctx = makeMockContext("Error: Cannot find module './rolldown-binding.wasi.cjs'");
    const res = await new TestsCoverageStation().run(ctx);
    expect(res.status).toBe('warn');
    expect(res.findings[0]?.title).toContain('Entorno incompatible');
  });

  it('Estación 5 devuelve warn (no fail) cuando el volumen Docker :ro impide escribir test-results (EROFS)', async () => {
    const ctx = makeMockContext("Error: EROFS: read-only file system, rmdir '/repo/test-results'");
    const res = await new E2eBrowserStation().run(ctx);
    expect(res.status).toBe('warn');
    expect(res.findings[0]?.title).toContain('Playwright requiere entorno');
  });
});
