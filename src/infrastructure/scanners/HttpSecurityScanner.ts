import type { Finding } from '../../domain/types.js';
import { walkRepoFiles } from '../fs/RepoFileWalker.js';

const SERVER_EXTENSIONS = new Set(['.ts', '.js', '.mjs', '.cjs', '.php', '.py', '.go', '.cs']);
const CONF_EXTENSIONS = new Set(['.conf']);

const XFF_HEADER_REGEX = /x-forwarded-for|HTTP_X_FORWARDED_FOR/i;
const XFF_FIRST_HOP_REGEX =
  /(?:split\s*\(\s*['"],['"]\s*\)|explode\s*\(\s*['"],['"]\s*,[^)]+\))[\s\S]{0,80}(?:\[\s*0\s*\]|\.shift\s*\(\s*\)|\.at\s*\(\s*0\s*\))|reset\s*\(\s*explode\s*\(\s*['"],['"]/i;
const XFF_SAFE_HOP_EXPR_REGEX =
  /(?:split|explode)\s*\([^)]*\)[^;\n]{0,40}(?:\.pop\s*\(\s*\)|\.at\s*\(\s*-1\s*\)|length\s*-\s*1)|\bend\s*\(\s*\$[\w[\]'"]+/i;

const HEALTH_ROUTE_REGEX = /['"]\/(?:api\/)?health['"]/i;
const NEW_ROUTE_LINE_REGEX =
  /^\s*(?:case\s+['"]\/|default\s*:|if\s*\([^)]*(?:pathname|req\.url|url\.pathname)\b|(?:app|router)\.(?:get|post|put|patch|delete|use)\s*\()/i;
const STATIC_OK_REGEX = /status['"]?\s*[:=]\s*['"]ok['"]|res\.end\s*\(\s*['"]ok['"]\s*\)|sendJson\([^)]*['"]ok['"]/i;
const REAL_CHECK_REGEX =
  /\b(?:await\s|ping|query|isReady|isHealthy|check\w*|db|redis|probe|access\s*\(|stat\s*\(|uptime|memoryUsage|fetch\s*\(|request\s*\()/i;

const SERVER_DEF_REGEX =
  /\b(?:createServer|express\s*\(|fastify\s*\(|new\s+Hono|http\.HandleFunc|MapPost|@app\.(?:route|post)|\$_SERVER\[['"]REQUEST_METHOD['"]\])/i;
const API_ENDPOINT_REGEX =
  /['"]\/api(?:\/|['"])|\b(?:app|router)\.(?:get|post|put|patch|delete|use)\s*\(\s*['"]\/api|\bmethod\s*===\s*['"]POST['"]|\.post\s*\(|MapPost|@app\.post/i;
const RATE_LIMIT_REGEX =
  /\b(?:429|Retry-After|rateLimit|rateLimiter|RateLimiter|express-rate-limit|@fastify\/rate-limit|slowapi|limit_req|throttle|Throttle)\b/i;

function isIgnoredServerFile(relativePath: string): boolean {
  const norm = relativePath.replace(/\\/g, '/');
  return (
    norm.startsWith('tests/') ||
    norm.startsWith('test/') ||
    norm.startsWith('e2e/') ||
    norm.startsWith('public/') ||
    norm.includes('.test.') ||
    norm.includes('.spec.') ||
    norm.includes('HttpSecurityScanner') ||
    norm.includes('DomainRiskClassifier')
  );
}

function scanXffFirstHop(relativePath: string, lines: readonly string[]): Finding[] {
  const findings: Finding[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (/^\s*(?:\/\/|#|\/\*|\*)/.test(line)) continue;
    if (!XFF_HEADER_REGEX.test(line)) continue;

    const windowText = lines.slice(i, i + 4).join('\n');
    if (XFF_SAFE_HOP_EXPR_REGEX.test(windowText)) continue;
    if (!XFF_FIRST_HOP_REGEX.test(windowText)) continue;

    findings.push({
      severity: 'error',
      ruleId: 'xff-first-hop',
      title: 'IP del cliente obtenida del primer valor de X-Forwarded-For',
      file: relativePath,
      line: i + 1,
      reason: 'El primer elemento de `X-Forwarded-For` puede ser falsificado por el cliente, permitiendo evadir rate limiting o registros de auditoría.',
      howToFix: 'Prioriza `X-Real-IP` fijado por tu proxy inverso o toma el último hop confiable (`.pop()` / `.at(-1)`).'
    });
  }
  return findings;
}

function extractHealthHandlerBody(lines: readonly string[], startIndex: number): string {
  const maxEnd = Math.min(lines.length, startIndex + 14);
  const collected: string[] = [];
  let seenStaticResponse = false;

  for (let i = startIndex; i < maxEnd; i += 1) {
    const line = lines[i] ?? '';
    if (i > startIndex && NEW_ROUTE_LINE_REGEX.test(line)) break;
    collected.push(line);
    if (STATIC_OK_REGEX.test(line)) seenStaticResponse = true;
    if (seenStaticResponse && /\breturn\b/.test(line)) break;
  }
  return collected.join('\n');
}

function scanStaticHealthcheck(relativePath: string, lines: readonly string[]): Finding[] {
  const findings: Finding[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (!HEALTH_ROUTE_REGEX.test(line)) continue;

    const windowText = extractHealthHandlerBody(lines, i);
    if (STATIC_OK_REGEX.test(windowText) && !REAL_CHECK_REGEX.test(windowText)) {
      findings.push({
        severity: 'warning',
        ruleId: 'static-healthcheck',
        title: 'Endpoint de health check devuelve "ok" estático',
        file: relativePath,
        line: i + 1,
        reason: 'El endpoint `/health` o `/api/health` responde `ok` fijo sin verificar estado real ni dependencias críticas.',
        howToFix: 'Comprueba la disponibilidad real de dependencias críticas (BD, caché, disco o upstreams) y devuelve HTTP 503 si alguna falla.'
      });
    }
  }
  return findings;
}

export async function scanHttpSecurity(repoPath: string): Promise<{
  filesScanned: number;
  findings: Finding[];
}> {
  const [rawServerFiles, confFiles] = await Promise.all([
    walkRepoFiles(repoPath, SERVER_EXTENSIONS, 220),
    walkRepoFiles(repoPath, CONF_EXTENSIONS, 40)
  ]);

  const serverFiles = rawServerFiles.filter((f) => !isIgnoredServerFile(f.relativePath));
  const findings: Finding[] = [];
  let serverFile: string | null = null;
  let apiRouteFile: string | null = null;
  let hasRateLimit = false;

  for (const conf of confFiles) {
    if (/limit_req/i.test(conf.content)) {
      hasRateLimit = true;
    }
  }

  for (const file of serverFiles) {
    const lines = file.content.split(/\r?\n/);
    findings.push(...scanXffFirstHop(file.relativePath, lines));
    findings.push(...scanStaticHealthcheck(file.relativePath, lines));

    if (!serverFile && SERVER_DEF_REGEX.test(file.content)) {
      serverFile = file.relativePath;
    }
    if (!apiRouteFile && API_ENDPOINT_REGEX.test(file.content)) {
      apiRouteFile = file.relativePath;
    }
    if (RATE_LIMIT_REGEX.test(file.content)) {
      hasRateLimit = true;
    }
  }

  if (serverFile && apiRouteFile && !hasRateLimit) {
    findings.push({
      severity: 'warning',
      ruleId: 'api-no-rate-limit',
      title: 'API HTTP expuesta sin rate limit visible',
      file: apiRouteFile,
      line: 1,
      reason: 'Se detectaron endpoints HTTP (`/api/` o `POST`) sin limitación de peticiones visible en código (`429`, `Retry-After`, rate limiter) ni en Nginx (`limit_req`).',
      howToFix: 'Añade limitación por IP/usuario devolviendo HTTP `429` con cabecera `Retry-After`, o configura `limit_req` en Nginx.'
    });
  }

  return {
    filesScanned: serverFiles.length + confFiles.length,
    findings
  };
}
