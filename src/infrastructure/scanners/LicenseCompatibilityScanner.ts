import { access, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Finding } from '../../domain/types.js';

export interface LicenseScanOptions {
  readonly requireLegalFiles?: boolean;
  readonly severity?: 'warning' | 'error';
}

export interface LicenseScanResult {
  readonly filesChecked: number;
  readonly projectLicense?: string;
  readonly findings: readonly Finding[];
}

const LICENSE_FILE_CANDIDATES = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'COPYING'] as const;
const SECURITY_FILE_CANDIDATES = ['SECURITY.md', path.join('.github', 'SECURITY.md')] as const;
const PROJECT_INDICATORS = [
  'package.json',
  'composer.json',
  'pyproject.toml',
  'go.mod',
  'pubspec.yaml',
  '.git'
] as const;

const PERMISSIVE_OR_PROPRIETARY_REGEX =
  /^(MIT|ISC|BSD|Apache|Unlicense|0BSD|CC0|proprietary|UNLICENSED)/i;
const STRONG_COPYLEFT_REGEX = /\b(AGPL|GPL)(?:-[0-9.]+)?(?:-only|-or-later)?\b/i;
const PERMISSIVE_DUAL_REGEX = /\b(MIT|ISC|BSD|Apache|Unlicense|0BSD)\b/i;
const MAX_LICENSE_FINDINGS = 5;

async function pathExists(target: string): Promise<boolean> {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

async function readJsonFile(filePath: string): Promise<Record<string, unknown> | undefined> {
  try {
    const raw = await readFile(filePath, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

async function hasProjectIndicator(repoPath: string): Promise<boolean> {
  for (const name of PROJECT_INDICATORS) {
    if (await pathExists(path.join(repoPath, name))) return true;
  }
  try {
    const entries = await readdir(repoPath);
    return entries.some((entry) => entry.toLowerCase().endsWith('.csproj'));
  } catch {
    return false;
  }
}

function normalizeLicenseField(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim().length > 0) {
    return value.trim();
  }
  if (Array.isArray(value)) {
    const parts = value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
    return parts.length > 0 ? parts.join(' OR ') : undefined;
  }
  return undefined;
}

async function detectProjectLicense(repoPath: string): Promise<{
  license?: string;
  isPrivate: boolean;
}> {
  const pkg = await readJsonFile(path.join(repoPath, 'package.json'));
  const isPrivate = pkg?.private === true;
  const pkgLic = normalizeLicenseField(pkg?.license);
  if (pkgLic) return { license: pkgLic, isPrivate };

  const composer = await readJsonFile(path.join(repoPath, 'composer.json'));
  const composerLic = normalizeLicenseField(composer?.license);
  if (composerLic) return { license: composerLic, isPrivate };

  try {
    const py = await readFile(path.join(repoPath, 'pyproject.toml'), 'utf8');
    const strMatch = /^\s*license\s*=\s*["']([^"']+)["']/m.exec(py);
    const tblMatch = /^\s*license\s*=\s*\{\s*text\s*=\s*["']([^"']+)["']/m.exec(py);
    const pyLic = strMatch?.[1]?.trim() ?? tblMatch?.[1]?.trim();
    if (pyLic) return { license: pyLic, isPrivate };
  } catch {
    // pyproject.toml no presente o ilegible
  }

  if (isPrivate) {
    return { license: 'proprietary', isPrivate: true };
  }
  return { isPrivate: false };
}

export function isStrongCopyleftConflict(depLicense: string): boolean {
  const trimmed = depLicense.trim();
  if (!trimmed) return false;
  if (/\bOR\b/i.test(trimmed) && PERMISSIVE_DUAL_REGEX.test(trimmed)) {
    return false;
  }
  return STRONG_COPYLEFT_REGEX.test(trimmed);
}

function isPermissiveOrProprietary(license: string): boolean {
  return PERMISSIVE_OR_PROPRIETARY_REGEX.test(license) && !STRONG_COPYLEFT_REGEX.test(license);
}

async function checkNpmLockfile(
  repoPath: string,
  projectLicense: string,
  severity: 'warning' | 'error'
): Promise<{ checked: boolean; findings: Finding[] }> {
  const lockPath = path.join(repoPath, 'package-lock.json');
  const lock = await readJsonFile(lockPath);
  if (!lock || !lock.packages || typeof lock.packages !== 'object') {
    return { checked: false, findings: [] };
  }

  const findings: Finding[] = [];
  const pkgs = lock.packages as Record<string, unknown>;
  for (const [pkgPath, meta] of Object.entries(pkgs)) {
    if (!pkgPath || !meta || typeof meta !== 'object') continue;
    const entry = meta as Record<string, unknown>;
    if (entry.dev === true) continue;
    const depLic = normalizeLicenseField(entry.license);
    if (!depLic || !isStrongCopyleftConflict(depLic)) continue;

    const depName = pkgPath.replace(/^.*node_modules\//, '');
    findings.push({
      severity,
      title: `[Licencias] Dependencia con licencia copyleft fuerte (${depName}: ${depLic}) en proyecto ${projectLicense}`,
      file: 'package-lock.json',
      reason: `Una dependencia de ejecución bajo ${depLic} puede introducir obligaciones de licencia incompatibles con un proyecto ${projectLicense}.`,
      howToFix: 'Revisa los términos de la licencia con asesoramiento legal o sustituye el paquete por una alternativa permisiva (MIT/Apache-2.0/BSD).'
    });
    if (findings.length >= MAX_LICENSE_FINDINGS) break;
  }
  return { checked: true, findings };
}

async function checkComposerLockfile(
  repoPath: string,
  projectLicense: string,
  severity: 'warning' | 'error'
): Promise<{ checked: boolean; findings: Finding[] }> {
  const lock = await readJsonFile(path.join(repoPath, 'composer.lock'));
  if (!lock || !Array.isArray(lock.packages)) {
    return { checked: false, findings: [] };
  }

  const findings: Finding[] = [];
  for (const rawPkg of lock.packages) {
    if (!rawPkg || typeof rawPkg !== 'object') continue;
    const entry = rawPkg as Record<string, unknown>;
    const depLic = normalizeLicenseField(entry.license);
    if (!depLic || !isStrongCopyleftConflict(depLic)) continue;

    const depName = typeof entry.name === 'string' ? entry.name : 'paquete';
    findings.push({
      severity,
      title: `[Licencias] Dependencia con licencia copyleft fuerte (${depName}: ${depLic}) en proyecto ${projectLicense}`,
      file: 'composer.lock',
      reason: `Una dependencia de ejecución bajo ${depLic} puede introducir obligaciones de licencia incompatibles con un proyecto ${projectLicense}.`,
      howToFix: 'Verifica la compatibilidad de la licencia o reemplaza el paquete por una alternativa compatible con tu modelo de distribución.'
    });
    if (findings.length >= MAX_LICENSE_FINDINGS) break;
  }
  return { checked: true, findings };
}

export async function scanLegalFilesAndLicenses(
  repoPath: string,
  options: LicenseScanOptions = {}
): Promise<LicenseScanResult> {
  const severity = options.severity ?? 'warning';
  const requireLegalFiles = options.requireLegalFiles !== false;
  const findings: Finding[] = [];
  let filesChecked = 0;

  const { license: projectLicense, isPrivate } = await detectProjectLicense(repoPath);
  const isProprietaryLabel = projectLicense ? /^(proprietary|UNLICENSED)$/i.test(projectLicense) : false;

  if (requireLegalFiles && (await hasProjectIndicator(repoPath))) {
    const hasLicense = (
      await Promise.all(LICENSE_FILE_CANDIDATES.map((f) => pathExists(path.join(repoPath, f))))
    ).some(Boolean);
    filesChecked += 1;

    if (!hasLicense && !isPrivate && !isProprietaryLabel) {
      findings.push({
        severity,
        title: '[Legal] Falta archivo LICENSE en la raíz del repositorio',
        reason: 'Sin un archivo LICENSE explícito, un repositorio público carece de términos claros de uso, modificación y distribución.',
        howToFix: 'Añade un archivo LICENSE (por ejemplo MIT o Apache-2.0) o declara `"private": true` / `"license": "proprietary"` si es privado.'
      });
    }

    const hasSecurity = (
      await Promise.all(SECURITY_FILE_CANDIDATES.map((f) => pathExists(path.join(repoPath, f))))
    ).some(Boolean);
    filesChecked += 1;

    if (!hasSecurity) {
      findings.push({
        severity,
        title: '[Legal] Falta archivo SECURITY.md en el repositorio',
        reason: 'SECURITY.md documenta cómo reportar vulnerabilidades de forma responsable y aclara el modelo de soporte.',
        howToFix: 'Crea `SECURITY.md` en la raíz (o en `.github/SECURITY.md`) con un canal de contacto y política de divulgación.'
      });
    }
  }

  if (projectLicense && isPermissiveOrProprietary(projectLicense)) {
    const npmCheck = await checkNpmLockfile(repoPath, projectLicense, severity);
    if (npmCheck.checked) filesChecked += 1;
    findings.push(...npmCheck.findings);

    const composerCheck = await checkComposerLockfile(repoPath, projectLicense, severity);
    if (composerCheck.checked) filesChecked += 1;
    findings.push(...composerCheck.findings);
  }

  return {
    filesChecked,
    ...(projectLicense ? { projectLicense } : {}),
    findings
  };
}
