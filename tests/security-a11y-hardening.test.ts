import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { detectRepoStack } from '../src/application/DetectRepoStack.js';
import { RunItvInspection } from '../src/application/RunItvInspection.js';
import { applyRuleExceptions } from '../src/domain/ruleExceptions.js';
import { loadRepoItvConfig } from '../src/infrastructure/config/loadRepoItvConfig.js';
import { SafeCommandExecutor } from '../src/infrastructure/exec/SafeCommandExecutor.js';
import { scanHttpSecurity } from '../src/infrastructure/scanners/HttpSecurityScanner.js';
import { scanInfraRuntime } from '../src/infrastructure/scanners/InfraRuntimeScanner.js';
import {
  isPublicIpv4,
  scanTrackedPublicIpsAndHygiene
} from '../src/infrastructure/scanners/TrackedPublicIpScanner.js';
import { scanUiResilience } from '../src/infrastructure/scanners/UiResilienceScanner.js';
import { AccessibilityUiStation } from '../src/infrastructure/stations/AccessibilityUiStation.js';

const tempDirs: string[] = [];

async function makeTempRepo(prefix = 'itv-harden-'): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function writeRepoFile(repoDir: string, relPath: string, content: string): Promise<void> {
  const fullPath = path.join(repoDir, relPath);
  await mkdir(path.dirname(fullPath), { recursive: true });
  await writeFile(fullPath, content, 'utf8');
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0, tempDirs.length).map((dir) => rm(dir, { recursive: true, force: true }))
  );
});

describe('Station 4 & 6 hardening rules (#43, #44, #45)', () => {
  it('detects unprotected localStorage and aria-modal without focus trap (#43)', async () => {
    const badRepo = await makeTempRepo('itv-ui-bad-');
    await writeRepoFile(
      badRepo,
      'public/app.js',
      `
const lang = localStorage.getItem('lang');
modal.setAttribute('aria-modal', 'true');
`
    );
    const badScan = await scanUiResilience(badRepo);
    expect(badScan.findings.some((f) => f.ruleId === 'unsafe-local-storage' && f.severity === 'warning')).toBe(true);
    expect(badScan.findings.some((f) => f.ruleId === 'aria-modal-no-focus-trap' && f.severity === 'warning')).toBe(true);

    const goodRepo = await makeTempRepo('itv-ui-good-');
    await writeRepoFile(
      goodRepo,
      'public/app.js',
      `
function readStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
dialog.showModal();
`
    );
    await writeRepoFile(goodRepo, 'public/index.html', '<html lang="es"><body><dialog aria-modal="true"></dialog></body></html>');
    const goodScan = await scanUiResilience(goodRepo);
    expect(goodScan.findings).toEqual([]);

    const trapRepo = await makeTempRepo('itv-ui-trap-');
    await writeRepoFile(
      trapRepo,
      'public/modal.js',
      `
backdrop.setAttribute('aria-modal', 'true');
backdrop.addEventListener('keydown', (e) => {
  if (e.key === 'Tab' && e.shiftKey) {
    firstFocusable.focus();
  }
});
`
    );
    const trapScan = await scanUiResilience(trapRepo);
    expect(trapScan.findings).toEqual([]);
  });

  it('detects DEPLOY_USER=root default and WHATWG bad ports with fetch() (#44)', async () => {
    const badRepo = await makeTempRepo('itv-infra-bad-');
    await writeRepoFile(badRepo, 'package.json', JSON.stringify({ name: 'bad-infra' }));
    await writeRepoFile(badRepo, 'bin/deploy.sh', '#!/usr/bin/env bash\nDEPLOY_USER="${DEPLOY_USER:-root}"\n');
    await writeRepoFile(badRepo, 'src/config.ts', 'export const url = "http://127.0.0.1:4190/mcp";\n');
    await writeRepoFile(badRepo, 'src/client.ts', 'export const call = (u: string) => fetch(u);\n');

    const badStack = await detectRepoStack(badRepo);
    const badScan = await scanInfraRuntime(badRepo, badStack);
    expect(badScan.findings.some((f) => f.ruleId === 'deploy-user-root' && f.severity === 'warning')).toBe(true);
    expect(badScan.findings.some((f) => f.ruleId === 'whatwg-bad-port' && f.severity === 'warning')).toBe(true);

    const goodRepo = await makeTempRepo('itv-infra-good-');
    await writeRepoFile(goodRepo, 'package.json', JSON.stringify({ name: 'good-infra' }));
    await writeRepoFile(goodRepo, 'bin/deploy.sh', '#!/usr/bin/env bash\nDEPLOY_USER="${DEPLOY_USER:-deploy}"\n');
    await writeRepoFile(goodRepo, 'src/config.ts', 'export const url = "http://127.0.0.1:4180/mcp";\n');
    await writeRepoFile(
      goodRepo,
      'src/client.ts',
      'import http from "node:http";\nexport const call = (u: string) => http.request(u);\n'
    );
    await writeRepoFile(goodRepo, 'src/other.ts', 'export const legacy = "http://127.0.0.1:4190/mcp";\n');

    const goodStack = await detectRepoStack(goodRepo);
    const goodScan = await scanInfraRuntime(goodRepo, goodStack);
    expect(goodScan.findings).toEqual([]);

    const envBadRepo = await makeTempRepo('itv-infra-env-bad-');
    await writeRepoFile(envBadRepo, 'package.json', JSON.stringify({ name: 'env-bad' }));
    await writeRepoFile(
      envBadRepo,
      '.env.example',
      '# DEPLOY_USER=root\nDEPLOY_HOST=\nDEPLOY_USER=root\n'
    );
    const envBadScan = await scanInfraRuntime(envBadRepo, await detectRepoStack(envBadRepo));
    expect(envBadScan.findings).toHaveLength(1);
    expect(envBadScan.findings[0]).toMatchObject({
      ruleId: 'deploy-user-root',
      severity: 'warning',
      file: '.env.example',
      line: 3
    });

    const envGoodRepo = await makeTempRepo('itv-infra-env-good-');
    await writeRepoFile(envGoodRepo, 'package.json', JSON.stringify({ name: 'env-good' }));
    await writeRepoFile(envGoodRepo, '.env.example', '# DEPLOY_USER=root\nDEPLOY_USER=deploy\n');
    const envGoodScan = await scanInfraRuntime(envGoodRepo, await detectRepoStack(envGoodRepo));
    expect(envGoodScan.findings).toEqual([]);
  });

  it('validates public IPv4 classification and blocks tracked public IPs while warning tracked MEMORY.md (#45)', async () => {
    expect(isPublicIpv4('45.67.89.10')).toBe(true);
    expect(isPublicIpv4('1.1.1.1')).toBe(true);
    expect(isPublicIpv4('0.0.0.0')).toBe(false);
    expect(isPublicIpv4('10.0.0.5')).toBe(false);
    expect(isPublicIpv4('100.64.1.1')).toBe(false);
    expect(isPublicIpv4('127.0.0.1')).toBe(false);
    expect(isPublicIpv4('169.254.1.1')).toBe(false);
    expect(isPublicIpv4('172.16.5.1')).toBe(false);
    expect(isPublicIpv4('192.0.2.10')).toBe(false);
    expect(isPublicIpv4('192.168.1.1')).toBe(false);
    expect(isPublicIpv4('198.18.0.1')).toBe(false);
    expect(isPublicIpv4('198.51.100.5')).toBe(false);
    expect(isPublicIpv4('203.0.113.9')).toBe(false);
    expect(isPublicIpv4('224.0.0.1')).toBe(false);
    expect(isPublicIpv4('999.1.1.1')).toBe(false);

    const repo = await makeTempRepo('itv-ip-git-');
    await writeRepoFile(repo, 'docs/notes.md', 'Server at 45.67.89.10\nversion: 1.2.3.4\nDocs: 203.0.113.10\n');
    await writeRepoFile(
      repo,
      'package-lock.json',
      JSON.stringify({ url: `http://${'45.67'}.${'89.11'}` })
    );
    await writeRepoFile(repo, 'MEMORY.md', '# private notes\n');
    await writeRepoFile(repo, 'memory_backups/old.md', '# backup\n');

    const executor = new SafeCommandExecutor();
    await executor.run('git', ['init'], { cwd: repo });
    await executor.run('git', ['add', '.'], { cwd: repo });

    const scan = await scanTrackedPublicIpsAndHygiene(repo, executor);
    expect(scan.trackedByGit).toBe(true);
    const ipFindings = scan.findings.filter((f) => f.ruleId === 'public-ipv4-tracked');
    expect(ipFindings).toHaveLength(1);
    expect(ipFindings[0]?.severity).toBe('error');
    expect(ipFindings[0]?.file).toBe('docs/notes.md');
    expect(scan.findings.some((f) => f.ruleId === 'tracked-memory-files' && f.severity === 'warning')).toBe(true);

    const cleanRepo = await makeTempRepo('itv-ip-clean-');
    await writeRepoFile(cleanRepo, 'docs/notes.md', 'Local 127.0.0.1 and RFC5737 198.51.100.12\nversion: 2.3.4.5\n');
    await executor.run('git', ['init'], { cwd: cleanRepo });
    await executor.run('git', ['add', '.'], { cwd: cleanRepo });
    const cleanScan = await scanTrackedPublicIpsAndHygiene(cleanRepo, executor);
    expect(cleanScan.findings).toEqual([]);
  });

  it('blocks X-Forwarded-For[0] and warns on static healthchecks and APIs without rate limit (#45)', async () => {
    const badRepo = await makeTempRepo('itv-http-bad-');
    await writeRepoFile(
      badRepo,
      'src/server.ts',
      `
import { createServer } from 'node:http';
createServer((req, res) => {
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  if (req.url === '/api/health') {
    res.end(JSON.stringify({ status: 'ok' }));
    return;
  }
  if (req.method === 'POST' && req.url === '/api/items') {
    res.end(ip);
  }
});
`
    );
    const badScan = await scanHttpSecurity(badRepo);
    expect(badScan.findings.some((f) => f.ruleId === 'xff-first-hop' && f.severity === 'error')).toBe(true);
    expect(badScan.findings.some((f) => f.ruleId === 'static-healthcheck' && f.severity === 'warning')).toBe(true);
    expect(badScan.findings.some((f) => f.ruleId === 'api-no-rate-limit' && f.severity === 'warning')).toBe(true);

    const goodRepo = await makeTempRepo('itv-http-good-');
    await writeRepoFile(
      goodRepo,
      'src/server.ts',
      `
import { createServer } from 'node:http';
createServer(async (req, res) => {
  const realIp = req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',').pop();
  if (req.url === '/api/health') {
    const ok = await db.ping();
    res.end(JSON.stringify({ status: ok ? 'ok' : 'down' }));
    return;
  }
  if (req.method === 'POST' && req.url === '/api/items') {
    if (rateLimited) {
      res.writeHead(429, { 'Retry-After': '60' });
      res.end();
      return;
    }
    res.end(String(realIp));
  }
});
`
    );
    await writeRepoFile(goodRepo, 'deploy/nginx.conf', 'limit_req zone=api burst=20;\n');
    const goodScan = await scanHttpSecurity(goodRepo);
    expect(goodScan.findings).toEqual([]);
  });

  it('loads and applies justified ruleExceptions from itv.config.json cleanly', async () => {
    const sampleFindings = [
      { severity: 'warning' as const, ruleId: 'static-healthcheck', title: 'Health', file: 'src/app.ts', reason: 'r', howToFix: 'f' },
      { severity: 'warning' as const, ruleId: 'static-healthcheck', title: 'Health2', file: 'src/other.ts', reason: 'r', howToFix: 'f' },
      { severity: 'warning' as const, ruleId: 'tracked-memory-files', title: 'Mem', file: 'MEMORY.md', reason: 'r', howToFix: 'f' }
    ];
    const filtered = applyRuleExceptions(sampleFindings, [
      { ruleId: 'static-healthcheck', file: 'src/app.ts', reason: 'Local dashboard' },
      { ruleId: 'tracked-memory-files', reason: 'Legacy history' }
    ]);
    expect(filtered.suppressedCount).toBe(2);
    expect(filtered.findings).toHaveLength(1);
    expect(filtered.findings[0]?.file).toBe('src/other.ts');

    const repo = await makeTempRepo('itv-exc-');
    await writeRepoFile(repo, 'public/app.js', "const x = localStorage.getItem('k');\n");
    await writeRepoFile(
      repo,
      'itv.config.json',
      JSON.stringify({
        ruleExceptions: [
          { ruleId: 'unsafe-local-storage', file: 'public/app.js', reason: 'Handled externally' }
        ]
      })
    );
    const loaded = await loadRepoItvConfig(repo);
    expect(loaded.config.ruleExceptions).toHaveLength(1);

    const runner = new RunItvInspection([new AccessibilityUiStation()], new SafeCommandExecutor());
    const report = await runner.execute({ repoPath: repo, slowMotionMs: 0 });
    expect(report.stations[0]?.status).toBe('pass');
  });

  it('covers CodeRabbit review regressions across config, scanners, and station reporting', async () => {
    // 1. Reject malformed file scopes instead of widening to repo-wide exception
    const cfgRepo = await makeTempRepo('itv-cr-cfg-');
    await writeRepoFile(
      cfgRepo,
      'itv.config.json',
      JSON.stringify({
        ruleExceptions: [
          { ruleId: 'xff-first-hop', file: ['src/a.ts'], reason: 'bad array' },
          { ruleId: 'xff-first-hop', file: '', reason: 'empty string' },
          { ruleId: 'xff-first-hop', file: 'src/a.ts', reason: 'valid scoped' }
        ]
      })
    );
    const cfg = await loadRepoItvConfig(cfgRepo);
    expect(cfg.config.ruleExceptions).toHaveLength(1);
    expect(cfg.config.ruleExceptions?.[0]?.file).toBe('src/a.ts');

    // 2. Public IPv4 after URL scheme + git ls-files -z unicode path
    const ipRepo = await makeTempRepo('itv-cr-ip-');
    const urlIp = `https://${'45.67'}.${'89.10'}/admin`;
    await writeRepoFile(ipRepo, 'docs/notas-é.md', `Panel: ${urlIp}\n`);
    const executor = new SafeCommandExecutor();
    await executor.run('git', ['init'], { cwd: ipRepo });
    await executor.run('git', ['add', '.'], { cwd: ipRepo });
    const ipScan = await scanTrackedPublicIpsAndHygiene(ipRepo, executor);
    expect(ipScan.findings.some((f) => f.ruleId === 'public-ipv4-tracked' && f.file === 'docs/notas-é.md')).toBe(true);

    // 3. HttpSecurityScanner: PHP 2-arg explode, unrelated .pop(), scoped /health, cross-file API
    const httpRepo = await makeTempRepo('itv-cr-http-');
    await writeRepoFile(
      httpRepo,
      'src/proxy.php',
      "<?php\n$ip = explode(',', $_SERVER['HTTP_X_FORWARDED_FOR'])[0];\n"
    );
    await writeRepoFile(
      httpRepo,
      'src/server.ts',
      `
import { createServer } from 'node:http';
createServer((req, res) => {
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0];
  queue.pop();
  res.end(ip);
});
`
    );
    await writeRepoFile(
      httpRepo,
      'src/routes.ts',
      `
switch (pathname) {
  case '/api/health':
    sendJson(res, 200, { status: 'ok' });
    return;
  case '/api/data':
    await loadData();
    return;
}
`
    );
    const httpScan = await scanHttpSecurity(httpRepo);
    expect(httpScan.findings.filter((f) => f.ruleId === 'xff-first-hop')).toHaveLength(2);
    expect(httpScan.findings.some((f) => f.ruleId === 'static-healthcheck' && f.file === 'src/routes.ts')).toBe(true);
    expect(httpScan.findings.some((f) => f.ruleId === 'api-no-rate-limit' && f.file === 'src/routes.ts')).toBe(true);

    // 4. InfraRuntimeScanner: per-call native HTTP vs fetch discrimination
    const infraRepo = await makeTempRepo('itv-cr-infra-');
    await writeRepoFile(infraRepo, 'package.json', JSON.stringify({ name: 'cr-infra' }));
    await writeRepoFile(
      infraRepo,
      'src/mixed.ts',
      `
import http from 'node:http';
export const safe = () => http.get('http://127.0.0.1:4190/mcp');
export const other = () => fetch('https://example.com');
`
    );
    await writeRepoFile(
      infraRepo,
      'src/badFetch.ts',
      "export const bad = () => fetch('http://127.0.0.1:4190/mcp');\n"
    );
    const infraScan = await scanInfraRuntime(infraRepo, await detectRepoStack(infraRepo));
    const portFindings = infraScan.findings.filter((f) => f.ruleId === 'whatwg-bad-port');
    expect(portFindings.some((f) => f.file === 'src/mixed.ts')).toBe(false);
    expect(portFindings.some((f) => f.file === 'src/badFetch.ts')).toBe(true);

    // 5. UiResilienceScanner: Allman try/catch OK, try/finally warns, catch body warns, clean UI passes (not skipped)
    const uiRepo = await makeTempRepo('itv-cr-ui-');
    await writeRepoFile(
      uiRepo,
      'public/app.js',
      `
function safeAllman() {
  try
  {
    return localStorage.getItem('ok');
  }
  catch {
    return null;
  }
}
`
    );
    const runner = new RunItvInspection([new AccessibilityUiStation()], new SafeCommandExecutor());
    const cleanUiReport = await runner.execute({ repoPath: uiRepo, slowMotionMs: 0 });
    expect(cleanUiReport.stations[0]?.status).toBe('pass');

    const badTryRepo = await makeTempRepo('itv-cr-try-');
    await writeRepoFile(
      badTryRepo,
      'public/a.js',
      `
try {
  localStorage.setItem('no-catch', '1');
} finally {
  done();
}
`
    );
    await writeRepoFile(
      badTryRepo,
      'public/b.js',
      `
try {
  ok();
} catch {
  localStorage.setItem('in-catch', '1');
}
`
    );
    const badTryScan = await scanUiResilience(badTryRepo);
    expect(badTryScan.findings.filter((f) => f.ruleId === 'unsafe-local-storage')).toHaveLength(2);
  });
});
