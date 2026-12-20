import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { CommandExecutor, CommandResult, RepoStack } from '../src/domain/types.js';
import { loadRepoItvConfig } from '../src/infrastructure/config/loadRepoItvConfig.js';
import {
  isValidSpanishDniNie,
  scanLegalPiiAndAttribution
} from '../src/infrastructure/scanners/LegalPiiScanner.js';
import {
  isStrongCopyleftConflict,
  scanLegalFilesAndLicenses
} from '../src/infrastructure/scanners/LicenseCompatibilityScanner.js';
import { buildSecurityChecklist } from '../src/infrastructure/scanners/SecurityChecklistScanner.js';
import { SecurityCvesStation } from '../src/infrastructure/stations/SecurityCvesStation.js';

const tempDirs: string[] = [];

async function makeTempRepo(files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'itv-legal-pii-'));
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
    repoName: 'legal-demo',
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

describe('Controles legales, licencias y PII — Estación 4 (#36)', () => {
  it('sanitiza legalChecks en itv.config.json ignorando valores no booleanos', async () => {
    const dir = await makeTempRepo({
      'itv.config.json': JSON.stringify({
        legalChecks: {
          enabled: true,
          failOnFindings: 'yes',
          requireLegalFiles: false
        }
      })
    });
    const loaded = await loadRepoItvConfig(dir);
    expect(loaded.config.legalChecks).toEqual({
      enabled: true,
      requireLegalFiles: false
    });
  });

  it('detecta LICENSE y SECURITY.md faltantes en repos públicos y omite LICENSE en repos privados', async () => {
    const publicDir = await makeTempRepo({
      'package.json': JSON.stringify({ name: 'pub-pkg', license: 'MIT' })
    });
    const pubRes = await scanLegalFilesAndLicenses(publicDir);
    expect(pubRes.findings.some((f) => f.title.includes('LICENSE'))).toBe(true);
    expect(pubRes.findings.some((f) => f.title.includes('SECURITY.md'))).toBe(true);

    const privateDir = await makeTempRepo({
      'package.json': JSON.stringify({ name: 'priv-pkg', private: true }),
      'SECURITY.md': '# Security Policy\n'
    });
    const privRes = await scanLegalFilesAndLicenses(privateDir);
    expect(privRes.findings).toHaveLength(0);
  });

  it('detecta incompatibilidades copyleft fuertes en package-lock.json y composer.lock sin falsos positivos', async () => {
    expect(isStrongCopyleftConflict('AGPL-3.0-only')).toBe(true);
    expect(isStrongCopyleftConflict('GPL-3.0')).toBe(true);
    expect(isStrongCopyleftConflict('LGPL-2.1')).toBe(false);
    expect(isStrongCopyleftConflict('MIT OR GPL-2.0')).toBe(false);

    const npmDir = await makeTempRepo({
      LICENSE: 'MIT',
      'SECURITY.md': '# Security',
      'package.json': JSON.stringify({ name: 'mit-app', license: 'MIT' }),
      'package-lock.json': JSON.stringify({
        packages: {
          '': { name: 'mit-app', license: 'MIT' },
          'node_modules/agpl-dep': { license: 'AGPL-3.0-only' },
          'node_modules/dev-gpl': { license: 'GPL-3.0', dev: true },
          'node_modules/lgpl-dep': { license: 'LGPL-3.0' },
          'node_modules/dual-dep': { license: 'MIT OR GPL-2.0' }
        }
      })
    });
    const npmRes = await scanLegalFilesAndLicenses(npmDir);
    expect(npmRes.findings).toHaveLength(1);
    expect(npmRes.findings[0]?.title).toContain('agpl-dep');
    expect(npmRes.findings[0]?.file).toBe('package-lock.json');

    const phpDir = await makeTempRepo({
      LICENSE: 'MIT',
      'SECURITY.md': '# Security',
      'composer.json': JSON.stringify({ name: 'acme/app', license: 'proprietary' }),
      'composer.lock': JSON.stringify({
        packages: [
          { name: 'vendor/gpl-lib', license: ['GPL-3.0-or-later'] },
          { name: 'vendor/mit-lib', license: ['MIT'] }
        ]
      })
    });
    const phpRes = await scanLegalFilesAndLicenses(phpDir);
    expect(phpRes.findings).toHaveLength(1);
    expect(phpRes.findings[0]?.title).toContain('vendor/gpl-lib');
    expect(phpRes.findings[0]?.file).toBe('composer.lock');

    const gplDir = await makeTempRepo({
      LICENSE: 'GPL-3.0',
      'SECURITY.md': '# Security',
      'package.json': JSON.stringify({ name: 'gpl-app', license: 'GPL-3.0-only' }),
      'package-lock.json': JSON.stringify({
        packages: {
          '': { name: 'gpl-app' },
          'node_modules/gpl-dep': { license: 'GPL-3.0-only' }
        }
      })
    });
    const gplRes = await scanLegalFilesAndLicenses(gplDir);
    expect(gplRes.findings).toHaveLength(0);
  });

  it('detecta DNI/NIE válido (módulo 23), correo real, teléfono +34 y datasets sin atribución', async () => {
    const validDni = ['2345', '6789', 'D'].join('');
    const validNie = ['X123', '4567', 'L'].join('');
    const fakePersonalEmail = ['maria.garcia', '@', 'empresa-real.es'].join('');
    const fakePhone = ['+34', ' 644 ', '912 ', '345'].join('');
    const dummyPhone = ['+34', ' 612 ', '345 ', '678'].join('');
    const safeEmail = ['dev', '@', 'example.com'].join('');
    const localEmail = ['qa', '@', 'test.local'].join('');
    const gitRemote = ['git', '@', 'github.com:org/repo.git'].join('');

    expect(isValidSpanishDniNie(['2345', '6789'].join(''), 'D')).toBe(true);
    expect(isValidSpanishDniNie(['2345', '6789'].join(''), 'A')).toBe(false);
    expect(isValidSpanishDniNie(['1234', '5678'].join(''), 'Z')).toBe(false);

    const dirtyDir = await makeTempRepo({
      'src/fixtures.ts': [
        `export const doc1 = "${validDni}";`,
        `export const doc2 = "${validNie}";`
      ].join('\n'),
      'src/contact.ts': [
        `export const email = "${fakePersonalEmail}";`,
        `export const phone = "${fakePhone}";`,
        `export const safe = "${safeEmail}";`,
        `export const local = "${localEmail}";`,
        `export const gitUrl = "${gitRemote}";`,
        `export const dummy = "${dummyPhone}";`
      ].join('\n'),
      'src/ine.ts': 'export const URL = "https://servicios.ine.es/wstempus/js/ES/DATOS_TABLA/1";'
    });

    const dirtyRes = await scanLegalPiiAndAttribution(dirtyDir);
    expect(dirtyRes.disclaimer).toContain('asesoramiento jurídico');
    expect(dirtyRes.findings.some((f) => f.title.includes('[PII] Posible DNI/NIE'))).toBe(true);
    expect(dirtyRes.findings.some((f) => f.title.includes('[PII] Posible correo electrónico'))).toBe(true);
    expect(dirtyRes.findings.some((f) => f.title.includes('[PII] Posible teléfono personal'))).toBe(true);
    expect(dirtyRes.findings.some((f) => f.title.includes('[Atribución]'))).toBe(true);

    const cleanAttributedDir = await makeTempRepo({
      'src/ine.ts': 'export const URL = "https://servicios.ine.es/wstempus/js/ES/DATOS_TABLA/1";',
      'README.md': 'Fuente: Instituto Nacional de Estadística (INE).'
    });
    const cleanRes = await scanLegalPiiAndAttribution(cleanAttributedDir);
    expect(cleanRes.findings).toHaveLength(0);
  });

  it('Estación 4 emite warn por defecto, respeta enabled:false y bloquea con failOnFindings:true', async () => {
    const validDni = ['2345', '6789', 'D'].join('');
    const dir = await makeTempRepo({
      '.gitignore': '.env\n',
      'src/data.ts': `export const id = "${validDni}";\n`
    });
    const station = new SecurityCvesStation();

    const defaultRes = await station.run({
      repoPath: dir,
      stack: makeStack(dir),
      minCoverage: 75,
      commandTimeoutMs: 10_000,
      executor: noopExecutor
    });
    expect(defaultRes.status).toBe('warn');
    expect(defaultRes.findings.some((f) => f.title.includes('[PII]'))).toBe(true);

    const disabledRes = await station.run({
      repoPath: dir,
      stack: makeStack(dir),
      minCoverage: 75,
      commandTimeoutMs: 10_000,
      executor: noopExecutor,
      legalChecks: { enabled: false }
    });
    expect(disabledRes.findings.some((f) => f.title.includes('[PII]'))).toBe(false);

    const strictRes = await station.run({
      repoPath: dir,
      stack: makeStack(dir),
      minCoverage: 75,
      commandTimeoutMs: 10_000,
      executor: noopExecutor,
      legalChecks: { failOnFindings: true }
    });
    expect(strictRes.status).toBe('fail');
    expect(strictRes.findings.some((f) => f.severity === 'error' && f.title.includes('[PII]'))).toBe(true);
  });

  it('SecurityChecklistScanner usa español neutro estricto sin voseo residual', async () => {
    const dir = await makeTempRepo({ '.gitignore': '.env\n' });
    const { checklist } = await buildSecurityChecklist({
      repoPath: dir,
      stack: makeStack(dir),
      secretFindings: [],
      dependencyAuditStatus: 'pass',
      dependencyAuditDetail: '0 CVEs.'
    });
    const allText = checklist.items.map((item) => `${item.title} ${item.detail} ${item.recommendation}`).join(' ');
    expect(allText).not.toMatch(/\b(Agregá|Mové|Evitá|Firmá|Configurá|Guardá|Usá|Reemplazá|Verificá|Documentá|rotá|evaluá)\b/);
  });
});
