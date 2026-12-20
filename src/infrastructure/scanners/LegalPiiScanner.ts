import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Finding } from '../../domain/types.js';
import { walkRepoFiles } from '../fs/RepoFileWalker.js';

export interface LegalPiiScanOptions {
  readonly severity?: 'warning' | 'error';
}

export interface LegalPiiScanResult {
  readonly filesScanned: number;
  readonly findings: readonly Finding[];
  readonly disclaimer: string;
}

const SCAN_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs',
  '.php', '.py', '.json', '.csv', '.sql',
  '.yml', '.yaml', '.html', '.htm', '.vue', '.svelte',
  '.dart', '.go', '.cs'
]);

const VIEW_EXTENSIONS = new Set(['.html', '.htm', '.php', '.jsx', '.tsx', '.vue', '.svelte']);

const EXCLUDED_BASENAMES = new Set([
  'package-lock.json',
  'composer.lock',
  'pnpm-lock.yaml',
  'yarn.lock',
  'pubspec.lock',
  'package.json',
  'composer.json'
]);

const SELF_FILES = /(?:LegalPiiScanner|LicenseCompatibilityScanner)\.(?:ts|js)$/i;
const TEST_OR_FIXTURE_PATH =
  /(^|[\\/])(tests?|__tests__|spec|specs|e2e|fixtures?|mocks?|examples?)([\\/]|$)|\.(test|spec)\.[^.]+$/i;

const DNI_LETTERS = 'TRWAGMYFPDXBNJZSQVHLCKE';
const DNI_NIE_REGEX = /\b([0-9]{8}|[XYZ][0-9]{7})[- ]?([A-Z])\b/g;
const IGNORED_DNIS = new Set(['00000000T', '12345678Z']);

const EMAIL_REGEX = /(?<![/@\w])([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})(?!:)/g;
const SAFE_EMAIL_DOMAINS = new Set([
  'example.com', 'example.org', 'example.net',
  'test.local', 'test.com', 'test.dev', 'localhost', 'invalid',
  'demo.local', 'acme.test',
  'users.noreply.github.com', 'noreply.github.com',
  'sentry.io', 'w3.org', 'schema.org'
]);

const PHONE_REGEX = /(?<!\d)(\+34[\s.-]?[6789]\d{2}[\s.-]?\d{3}[\s.-]?\d{3})(?!\d)/g;
const IGNORED_PHONES = new Set(['600000000', '612345678', '666666666', '600123456']);

const PUBLIC_DATASET_HOSTS = [
  'servicios.ine.es',
  'opendata-ajuntament.barcelona.cat',
  'datos.gob.es',
  'analisi.transparenciacatalunya.cat',
  'opendata.aemet.es',
  'nap.dgt.es',
  'ec.europa.eu/eurostat',
  'boe.es/datosabiertos'
] as const;

const ATTRIBUTION_CUE_REGEX =
  /fuentes?:|source:|atribuci[oó]n|attribution|cc\s*by|open\s*data|datos\s+abiertos|instituto\s+nacional\s+de\s+estad[ií]stica|ajuntament\s+de\s+barcelona|eurostat|aemet|generalitat/i;

const DISCLAIMER =
  'Verificación técnica local de diligencia debida (archivos legales, compatibilidad de licencias, PII accidental y atribución de datos públicos). No sustituye asesoramiento jurídico formal.';

const MAX_PII_TOTAL = 5;
const MAX_PII_PER_FILE = 2;

export function isValidSpanishDniNie(digitsOrPrefix: string, letter: string): boolean {
  const normalized = `${digitsOrPrefix}${letter}`;
  if (IGNORED_DNIS.has(normalized)) return false;

  const numericStr = digitsOrPrefix
    .replace(/^X/, '0')
    .replace(/^Y/, '1')
    .replace(/^Z/, '2');
  const num = Number.parseInt(numericStr, 10);
  if (!Number.isFinite(num)) return false;
  return DNI_LETTERS[num % 23] === letter;
}

function lineNumberAt(content: string, index: number): number {
  return content.slice(0, index).split('\n').length;
}

function isSafeEmail(email: string): boolean {
  const lower = email.toLowerCase();
  if (lower.startsWith('git@')) return true;
  const atIndex = lower.lastIndexOf('@');
  if (atIndex === -1) return true;
  const domain = lower.slice(atIndex + 1);
  return SAFE_EMAIL_DOMAINS.has(domain) || domain.endsWith('.example') || domain.endsWith('.local');
}

function scanFileForPii(
  relativePath: string,
  content: string,
  severity: 'warning' | 'error',
  remainingBudget: number
): Finding[] {
  const hits: Finding[] = [];
  const cap = Math.min(MAX_PII_PER_FILE, remainingBudget);

  for (const match of content.matchAll(DNI_NIE_REGEX)) {
    if (hits.length >= cap) return hits;
    const prefix = match[1];
    const letter = match[2];
    if (!prefix || !letter || !isValidSpanishDniNie(prefix, letter)) continue;
    hits.push({
      severity,
      title: '[PII] Posible DNI/NIE real expuesto en código o fixture',
      file: relativePath,
      line: lineNumberAt(content, match.index ?? 0),
      reason: 'Se detectó un identificador con formato y dígito de control válidos de DNI/NIE español.',
      howToFix: 'Sustituye cualquier documento real por un valor sintético reservado (`00000000T` / `12345678Z`) o carga datos de prueba fuera de Git.'
    });
  }

  for (const match of content.matchAll(EMAIL_REGEX)) {
    if (hits.length >= cap) return hits;
    const email = match[1];
    if (!email || isSafeEmail(email)) continue;
    hits.push({
      severity,
      title: '[PII] Posible correo electrónico real expuesto en código o fixture',
      file: relativePath,
      line: lineNumberAt(content, match.index ?? 0),
      reason: 'Exponer correos personales reales en repositorios o fixtures aumenta el riesgo de privacidad.',
      howToFix: 'Usa dominios reservados (`@example.com`, `@test.local`) en ejemplos/tests o mueve contactos reales a configuración.'
    });
  }

  for (const match of content.matchAll(PHONE_REGEX)) {
    if (hits.length >= cap) return hits;
    const rawPhone = match[1];
    if (!rawPhone) continue;
    const localDigits = rawPhone.replace(/^\+34/, '').replace(/[\s.-]/g, '');
    if (IGNORED_PHONES.has(localDigits)) continue;
    hits.push({
      severity,
      title: '[PII] Posible teléfono personal expuesto en código o fixture',
      file: relativePath,
      line: lineNumberAt(content, match.index ?? 0),
      reason: 'Se detectó un número telefónico con prefijo +34 que podría pertenecer a una persona física.',
      howToFix: 'Reemplaza teléfonos reales por valores ficticios o parámetros de entorno.'
    });
  }

  return hits;
}

async function readAttributionContext(
  repoPath: string,
  viewContents: readonly string[]
): Promise<string> {
  const parts: string[] = [...viewContents];
  for (const name of ['README.md', 'README.en.md']) {
    try {
      parts.push(await readFile(path.join(repoPath, name), 'utf8'));
    } catch {
      // README ausente o ilegible
    }
  }
  return parts.join('\n');
}

export async function scanLegalPiiAndAttribution(
  repoPath: string,
  options: LegalPiiScanOptions = {}
): Promise<LegalPiiScanResult> {
  const severity = options.severity ?? 'warning';
  const allFiles = await walkRepoFiles(repoPath, SCAN_EXTENSIONS, 350);
  const findings: Finding[] = [];
  const viewContents: string[] = [];
  let datasetHit: { host: string; file: string; line: number } | undefined;
  let filesScanned = 0;

  for (const file of allFiles) {
    const basename = path.basename(file.relativePath);
    if (EXCLUDED_BASENAMES.has(basename) || SELF_FILES.test(file.relativePath)) {
      continue;
    }
    filesScanned += 1;

    if (findings.length < MAX_PII_TOTAL) {
      const fileHits = scanFileForPii(
        file.relativePath,
        file.content,
        severity,
        MAX_PII_TOTAL - findings.length
      );
      findings.push(...fileHits);
    }

    if (TEST_OR_FIXTURE_PATH.test(file.relativePath)) continue;

    if (VIEW_EXTENSIONS.has(path.extname(file.relativePath).toLowerCase())) {
      viewContents.push(file.content);
    }

    if (!datasetHit) {
      const lowerContent = file.content.toLowerCase();
      for (const host of PUBLIC_DATASET_HOSTS) {
        const idx = lowerContent.indexOf(host);
        if (idx !== -1) {
          datasetHit = {
            host,
            file: file.relativePath,
            line: lineNumberAt(file.content, idx)
          };
          break;
        }
      }
    }
  }

  if (datasetHit) {
    const attributionText = await readAttributionContext(repoPath, viewContents);
    if (!ATTRIBUTION_CUE_REGEX.test(attributionText)) {
      findings.push({
        severity,
        title: `[Atribución] Consumo de dataset público oficial (${datasetHit.host}) sin atribución visible de fuente`,
        file: datasetHit.file,
        line: datasetHit.line,
        reason: 'Muchas licencias de datos abiertos (CC BY / NTI) exigen atribución explícita del organismo emisor en la interfaz o documentación.',
        howToFix: 'Incluye la fuente oficial y su enlace en el pie de página de la UI y en el README del proyecto.'
      });
    }
  }

  return {
    filesScanned,
    findings,
    disclaimer: DISCLAIMER
  };
}
