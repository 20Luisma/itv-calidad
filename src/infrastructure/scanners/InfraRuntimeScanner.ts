import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Finding, RepoStack } from '../../domain/types.js';
import { walkRepoFiles } from '../fs/RepoFileWalker.js';

export const WHATWG_BAD_PORTS: ReadonlySet<number> = new Set([
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79,
  87, 95, 101, 102, 103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137,
  139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515, 526, 530, 531, 532,
  540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723,
  2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669,
  6679, 6697, 10080
]);

const DEPLOY_EXTS = new Set(['.sh', '.bash', '.zsh', '']);
const NODE_EXTS = new Set(['.ts', '.js', '.mjs', '.cjs']);

const DEPLOY_USER_ROOT_REGEX =
  /\bDEPLOY_USER\s*=\s*["']?(?:\$\{[^}]*:-root\}|root)["']?(?:\s|$|#)/;
const FETCH_CALL_REGEX = /\bfetch\s*\(|\?\?\s*fetch\b|\bglobalThis\.fetch\b/;
const NATIVE_HTTP_IMPORT_REGEX = /from\s+['"]node:https?['"]|require\s*\(\s*['"]node:https?['"]\s*\)/;
const NODE_HTTP_CLIENT_REGEX = /\.(?:request|get)\s*\(/;
const NATIVE_HTTP_LINE_REGEX = /\bhttps?\.(?:get|request)\s*\(/i;
const FETCH_LINE_REGEX = /\bfetch\s*\(/i;
const URL_PORT_REGEX = /https?:\/\/[^/\s'"`)]+:(\d{1,5})(?:[/?#:'"`)\s]|$)/gi;
const ENV_PORT_REGEX = /\bPORT\s*=\s*["']?(\d{1,5})["']?(?:\s|$|#)/;

function isTestOrFrontend(relativePath: string): boolean {
  const norm = relativePath.replace(/\\/g, '/');
  return (
    norm.startsWith('tests/') ||
    norm.startsWith('test/') ||
    norm.startsWith('e2e/') ||
    norm.startsWith('public/') ||
    norm.includes('.test.') ||
    norm.includes('.spec.') ||
    norm.includes('InfraRuntimeScanner')
  );
}

const ENV_EXAMPLE_NAME_REGEX = /^\.env(?:\.[^/]+)?\.example$/i;

function scanDeployScripts(files: readonly { relativePath: string; content: string }[]): Finding[] {
  const findings: Finding[] = [];
  for (const file of files) {
    const norm = file.relativePath.replace(/\\/g, '/');
    const isDeployFile =
      norm.endsWith('.sh') ||
      norm.startsWith('bin/') ||
      norm.startsWith('deploy/') ||
      ENV_EXAMPLE_NAME_REGEX.test(norm);
    if (!isDeployFile || norm.includes('InfraRuntimeScanner')) continue;

    const lines = file.content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? '';
      if (/^\s*#/.test(line)) continue;
      if (!DEPLOY_USER_ROOT_REGEX.test(line)) continue;

      findings.push({
        severity: 'warning',
        ruleId: 'deploy-user-root',
        title: ENV_EXAMPLE_NAME_REGEX.test(norm)
          ? 'Plantilla de entorno con DEPLOY_USER=root'
          : 'Script de despliegue con DEPLOY_USER=root por defecto',
        file: file.relativePath,
        line: i + 1,
        reason: 'El despliegue cae en el usuario `root` si falta `DEPLOY_USER`, elevando el impacto de cualquier fallo en la aplicación o PM2.',
        howToFix: 'Configura un usuario dedicado sin privilegios (ej. `DEPLOY_USER=deploy` o `DEPLOY_USER="${DEPLOY_USER:-deploy}"`) o exige la variable sin fallback a `root`.'
      });
    }
  }
  return findings;
}

interface BadPortHit {
  readonly line: number;
  readonly port: number;
  readonly isNativeHttpCall: boolean;
  readonly isDirectFetchCall: boolean;
}

function collectBadPortsFromContent(content: string): BadPortHit[] {
  const hits: BadPortHit[] = [];
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (/^\s*(?:\/\/|#|\/\*|\*)/.test(line)) continue;
    const isNativeHttpCall = NATIVE_HTTP_LINE_REGEX.test(line);
    const isDirectFetchCall = FETCH_LINE_REGEX.test(line);

    URL_PORT_REGEX.lastIndex = 0;
    let urlMatch: RegExpExecArray | null;
    while ((urlMatch = URL_PORT_REGEX.exec(line)) !== null) {
      const port = Number(urlMatch[1]);
      if (WHATWG_BAD_PORTS.has(port)) {
        hits.push({ line: i + 1, port, isNativeHttpCall, isDirectFetchCall });
      }
    }

    const envMatch = ENV_PORT_REGEX.exec(line);
    if (envMatch?.[1]) {
      const port = Number(envMatch[1]);
      if (WHATWG_BAD_PORTS.has(port)) {
        hits.push({ line: i + 1, port, isNativeHttpCall: false, isDirectFetchCall: false });
      }
    }
  }
  return hits;
}

async function readRootEnvExamples(
  repoPath: string
): Promise<{ absolutePath: string; relativePath: string; content: string }[]> {
  let entries: string[];
  try {
    entries = await readdir(repoPath);
  } catch {
    return [];
  }
  const results: { absolutePath: string; relativePath: string; content: string }[] = [];
  for (const name of entries.filter((entry) => ENV_EXAMPLE_NAME_REGEX.test(entry)).sort()) {
    const absolutePath = path.join(repoPath, name);
    try {
      const content = await readFile(absolutePath, 'utf8');
      results.push({ absolutePath, relativePath: name, content });
    } catch {
      // Ignorar entradas no legibles o directorios
    }
  }
  return results;
}

export async function scanInfraRuntime(
  repoPath: string,
  stack: RepoStack
): Promise<{ filesScanned: number; findings: Finding[] }> {
  const [deployFiles, nodeFiles, envExamples] = await Promise.all([
    walkRepoFiles(repoPath, DEPLOY_EXTS, 120),
    stack.hasPackageJson ? walkRepoFiles(repoPath, NODE_EXTS, 200) : Promise.resolve([]),
    readRootEnvExamples(repoPath)
  ]);

  const findings: Finding[] = scanDeployScripts([...deployFiles, ...envExamples]);
  const backendNodeFiles = nodeFiles.filter((f) => !isTestOrFrontend(f.relativePath));

  if (backendNodeFiles.length > 0) {
    const usesNodeFetch = backendNodeFiles.some((f) =>
      f.content.split(/\r?\n/).some((line) => !/^\s*(?:\/\/|\/\*|\*)/.test(line) && FETCH_CALL_REGEX.test(line))
    );
    const usesNodeHttpClient = backendNodeFiles.some(
      (f) => NATIVE_HTTP_IMPORT_REGEX.test(f.content) && NODE_HTTP_CLIENT_REGEX.test(f.content)
    );

    const targets = [...backendNodeFiles, ...envExamples];

    for (const file of targets) {
      const fileUsesFetch =
        !/^\s*\.env/.test(file.relativePath) &&
        file.content.split(/\r?\n/).some((line) => !/^\s*(?:\/\/|\/\*|\*)/.test(line) && FETCH_CALL_REGEX.test(line));
      const hits = collectBadPortsFromContent(file.content);
      const reportedPorts = new Set<number>();

      for (const hit of hits) {
        if (hit.isNativeHttpCall) continue;
        const shouldReport = hit.isDirectFetchCall || fileUsesFetch || (usesNodeFetch && !usesNodeHttpClient);
        if (!shouldReport) continue;
        if (reportedPorts.has(hit.port)) continue;
        reportedPorts.add(hit.port);
        findings.push({
          severity: 'warning',
          ruleId: 'whatwg-bad-port',
          title: `Puerto prohibido por WHATWG Fetch en Node.js (${hit.port})`,
          file: file.relativePath,
          line: hit.line,
          reason: `En Node.js, \`fetch()\` (undici) bloquea el puerto ${hit.port} lanzando \`TypeError: fetch failed (bad port)\` aunque los tests con mocks pasen en verde.`,
          howToFix: 'Utiliza `node:http` / `node:https` nativo para comunicar con ese servicio local o cambia el puerto fuera de la lista WHATWG bad-ports.'
        });
      }
    }
  }

  return {
    filesScanned: deployFiles.length + envExamples.length + backendNodeFiles.length,
    findings
  };
}
