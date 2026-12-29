import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { CommandExecutor, Finding } from '../../domain/types.js';
import { walkRepoFiles } from '../fs/RepoFileWalker.js';

const MAX_TRACKED_FILES = 5_000;
const READ_BATCH_SIZE = 50;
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

const IPV4_REGEX = /(?<![\w.\-])(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})(?![\w.\-])/g;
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
): Promise<{ files: Array<{ relativePath: string; content: string }>; truncated: boolean; eligibleCount: number }> {
  const eligible = trackedPaths.filter((rel) => !shouldSkipPath(rel));
  const truncated = eligible.length > MAX_TRACKED_FILES;
  const targets = eligible.slice(0, MAX_TRACKED_FILES);
  const out: Array<{ relativePath: string; content: string }> = [];

  for (let i = 0; i < targets.length; i += READ_BATCH_SIZE) {
    const batch = targets.slice(i, i + READ_BATCH_SIZE);
    const loaded = await Promise.all(
      batch.map(async (rel) => {
        const abs = path.join(repoPath, rel);
        try {
          const info = await stat(abs);
          if (!info.isFile() || info.size > MAX_FILE_BYTES) return null;
          const content = await readFile(abs, 'utf8');
          if (content.includes('\u0000')) return null;
          return { relativePath: rel, content };
        } catch {
          return null;
        }
      })
    );
    for (const item of loaded) {
      if (item) out.push(item);
    }
  }
  return { files: out, truncated, eligibleCount: eligible.length };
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
  truncated?: boolean;
  findings: Finding[];
}> {
  const lsRes = await executor.run('git', ['ls-files', '-z'], { cwd: repoPath, timeoutMs: 5_000 });
  const trackedByGit = !lsRes.notFound && !lsRes.timedOut && lsRes.exitCode === 0;
  const trackedPaths = trackedByGit
    ? lsRes.stdout.split('\0').filter((entry) => entry.length > 0)
    : [];

  let files: Array<{ relativePath: string; content: string }>;
  let truncated = false;
  let eligibleCount = 0;

  if (trackedByGit) {
    const readRes = await readTrackedFiles(repoPath, trackedPaths);
    files = readRes.files;
    truncated = readRes.truncated;
    eligibleCount = readRes.eligibleCount;
  } else {
    const walked = (await walkRepoFiles(repoPath, TEXT_FALLBACK_EXTENSIONS, MAX_TRACKED_FILES)).filter(
      (f) => !shouldSkipPath(f.relativePath)
    );
    files = walked;
    eligibleCount = walked.length;
  }

  const findings: Finding[] = [];
  for (const file of files) {
    findings.push(...scanContentForPublicIps(file.relativePath, file.content));
  }

  if (truncated) {
    findings.push({
      severity: 'warning',
      ruleId: 'public-ipv4-scan-truncated',
      title: `Escaneo parcial de IPv4 públicas (${MAX_TRACKED_FILES}/${eligibleCount} archivos)`,
      reason: `El repositorio supera el límite de ${MAX_TRACKED_FILES} archivos elegibles; los restantes no fueron inspeccionados para evitar bloqueos de memoria.`,
      howToFix: 'Revisa los archivos restantes manualmente o divide el repositorio si almacena grandes volúmenes de texto.'
    });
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
    ...(truncated ? { truncated } : {}),
    findings
  };
}
