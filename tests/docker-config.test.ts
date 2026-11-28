import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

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
});
