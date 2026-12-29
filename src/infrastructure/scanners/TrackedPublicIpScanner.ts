import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { CommandExecutor, Finding } from '../../domain/types.js';
import { walkRepoFiles } from '../fs/RepoFileWalker.js';

const MAX_TRACKED_FILES = 500;
const MAX_FILE_BYTES = 512 * 1024;

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.svg', '.pdf', '.zip', '.vsix',
  '.woff', '.woff2', '.ttf', '.eot', '.mp4', '.mov', '.tar', '.gz', '.sqlite', '.db'
]);

const TEXT_FALLBACK_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.php', '.py', '.go', '.cs', '.dart',
  '.sh', '.md', '.yml', '.yaml', '.json', '.conf', '.env'
]);

const LOCKFILE_BASENAMES = new Set([
  'package-lock.json', 'composer.lock', 'yarn.lock', 'pnpm-lock.yaml',
  'cargo.lock', 'poetry.lock', 'pubspec.lock', 'go.sum'
]);

const IPV4_REGEX = /(?<![\w.\-/])(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})(?![\w.\-])/g;
const VERSION_PREFIX_REGEX =
  /(?:version|ver|release|build|assemblyversion|fileversion|oid|urn:oid|schema)\s*[:="']*\s*$/i;
const USER_AGENT_PREFIX_REGEX = /(?:Chrome|WebKit|Safari|Firefox|Mozilla|Edge)\/\s*$/i;
const MEMORY_PATH_REGEX = /(?:^|\/)MEMORY\.md$|(?:^|\/)memory_backups\//i;

function isReservedOrPrivateOctets(a: number, b: number, c: number): boolean {
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && c === 2) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  return false;
}

export function isPublicIpv4(ip: string): boolean {
  const parts = ip.split('.');
  if (parts.length !== 4) return false;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(part)) return false;
    const val = Number(part);
    if (val < 0 || val > 255) return false;
    nums.push(val);
  }
  const a = nums[0] ?? 0;
  const b = nums[1] ?? 0;
  const c = nums[2] ?? 0;
  return !isReservedOrPrivateOctets(a, b, c);
}

function shouldSkipPath(relativePath: string): boolean {
  const norm = relativePath.replace(/\\/g, '/');
  const base = path.basename(norm).toLowerCase();
  if (LOCKFILE_BASENAMES.has(base)) return true;
  if (norm.includes('TrackedPublicIpScanner')) return true;
  if (norm.includes('security-a11y-hardening.test.')) return true;
  const ext = path.extname(base);
  return BINARY_EXTENSIONS.has(ext);
}

async function readTrackedFiles(
  repoPath: string,
  trackedPaths: readonly string[]
): Promise<Array<{ relativePath: string; content: string }>> {
  const out: Array<{ relativePath: string; content: string }> = [];
  for (const rel of trackedPaths) {
    if (out.length >= MAX_TRACKED_FILES) break;
    if (shouldSkipPath(rel)) continue;
    const abs = path.join(repoPath, rel);
    try {
      const info = await stat(abs);
      if (!info.isFile() || info.size > MAX_FILE_BYTES) continue;
      const content = await readFile(abs, 'utf8');
      if (content.includes('\u0000')) continue;
      out.push({ relativePath: rel, content });
    } catch {
      // Archivo borrado del working tree o ilegible: omitir sin romper
    }
  }
  return out;
}

function scanContentForPublicIps(relativePath: string, content: string): Finding[] {
  const findings: Finding[] = [];
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    IPV4_REGEX.lastIndex = 0;
    const seenOnLine = new Set<string>();
    let match: RegExpExecArray | null;
    while ((match = IPV4_REGEX.exec(line)) !== null) {
      const ip = match[1];
      if (!ip || seenOnLine.has(ip)) continue;
      const prefix = line.slice(Math.max(0, match.index - 28), match.index);
      if (VERSION_PREFIX_REGEX.test(prefix) || USER_AGENT_PREFIX_REGEX.test(prefix)) continue;
      if (!isPublicIpv4(ip)) continue;

      seenOnLine.add(ip);
      findings.push({
        severity: 'error',
        ruleId: 'public-ipv4-tracked',
        title: `Dirección IPv4 pública versionada (${ip})`,
        file: relativePath,
        line: i + 1,
        reason: 'Se detectó una dirección IPv4 pública en un archivo rastreado por Git, exponiendo infraestructura real.',
        howToFix: 'Elimina la IP pública del repositorio, cárgala desde variables de entorno fuera de Git (`.env`) y usa IPs de documentación RFC 5737 (ej. `203.0.113.10`) en ejemplos.'
      });
    }
  }
  return findings;
}

export async function scanTrackedPublicIpsAndHygiene(
  repoPath: string,
  executor: CommandExecutor
): Promise<{
  filesScanned: number;
  trackedByGit: boolean;
  findings: Finding[];
}> {
  const lsRes = await executor.run('git', ['ls-files'], { cwd: repoPath, timeoutMs: 5_000 });
  const trackedByGit = !lsRes.notFound && !lsRes.timedOut && lsRes.exitCode === 0;
  const trackedPaths = trackedByGit
    ? lsRes.stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
    : [];

  const files = trackedByGit
    ? await readTrackedFiles(repoPath, trackedPaths)
    : (await walkRepoFiles(repoPath, TEXT_FALLBACK_EXTENSIONS, MAX_TRACKED_FILES)).filter(
        (f) => !shouldSkipPath(f.relativePath)
      );

  const findings: Finding[] = [];
  for (const file of files) {
    findings.push(...scanContentForPublicIps(file.relativePath, file.content));
  }

  if (trackedByGit) {
    const memoryTracked = trackedPaths.filter((p) => MEMORY_PATH_REGEX.test(p));
    if (memoryTracked.length > 0) {
      findings.push({
        severity: 'warning',
        ruleId: 'tracked-memory-files',
        title: `Archivos de memoria operativa versionados (${memoryTracked.length})`,
        file: memoryTracked[0] ?? 'MEMORY.md',
        line: 1,
        reason: `Se encontraron archivos internos de contexto/respaldo rastreados en Git (${memoryTracked.slice(0, 3).join(', ')}). Pueden filtrar rutas locales, notas internas o infraestructura.`,
        howToFix: 'Sácalos del índice con `git rm --cached MEMORY.md memory_backups/*` y añádelos a `.gitignore`.'
      });
    }
  }

  return {
    filesScanned: files.length,
    trackedByGit,
    findings
  };
}
