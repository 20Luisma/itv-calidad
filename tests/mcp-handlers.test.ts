import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { RunItvInspection } from '../src/application/RunItvInspection.js';
import type { InspectionReport, CommandExecutor } from '../src/domain/types.js';
import { SecurityCvesStation } from '../src/infrastructure/stations/SecurityCvesStation.js';
import {
  handleListStations,
  handlePrePushGatePrompt,
  handleReadPrePushSkillResource,
  handleRunItv,
  handleSecurityChecklist,
  loadPrePushSkillMarkdown,
  SKILL_URI,
  type InspectionRunner
} from '../src/interfaces/mcp/handlers.js';

const mockReport: InspectionReport = {
  schemaVersion: '1.0.0',
  inspectionId: 'insp-test-1',
  verdict: 'APTO',
  blocksPush: false,
  startedAt: '2026-11-23T22:00:00.000Z',
  finishedAt: '2026-11-23T22:00:02.000Z',
  totalDurationMs: 2000,
  stack: {
    repoPath: '/tmp/demo',
    repoName: 'demo',
    primaryStack: 'node',
    detectedStacks: ['node'],
    hasPackageJson: true,
    hasComposerJson: false,
    hasPythonProject: false,
    hasTypeScript: true,
    hasPlaywright: true,
    hasAccessibilityTooling: false,
    packageScripts: { test: 'vitest run' },
    composerScripts: {},
    gitBranch: 'main'
  },
  summary: { total: 7, passed: 7, warned: 0, failed: 0, skipped: 0 },
  stations: [
    {
      id: 'security-cves',
      order: 4,
      name: 'Estación 4 — Seguridad y Dependencias (CVEs)',
      shortName: 'Seguridad y CVEs',
      didacticExplanation: 'Audita CVEs y secretos',
      whyItMatters: 'Seguridad',
      status: 'pass',
      durationMs: 120,
      command: 'npm audit',
      summary: '0 CVEs y 0 secretos',
      rawOutput: '',
      findings: []
    }
  ],
  securityChecklist: {
    generatedAt: '2026-11-23T22:00:02.000Z',
    disclaimer: 'Guía técnica OWASP ASVS / RGPD Art. 32',
    automatedPassed: 6,
    automatedTotal: 6,
    scorePercent: 100,
    items: []
  }
};

describe('MCP Handlers (itv-calidad)', () => {
  it('list_itv_stations: lists all 7 ITV stations with didactic metadata', () => {
    const res = handleListStations();
    const parsed = JSON.parse(res.content[0]!.text);
    expect(parsed.totalStations).toBe(7);
    expect(parsed.stations[0].order).toBe(1);
  });

  it('run_itv: runs ITV inspection and formats both JSON and Markdown responses', async () => {
    const runner: InspectionRunner = {
      execute: vi.fn().mockResolvedValue(mockReport)
    };

    const jsonRes = await handleRunItv({ repoPath: '/tmp/demo' }, runner);
    expect(jsonRes.isError).toBeUndefined();
    const parsed = JSON.parse(jsonRes.content[0]!.text);
    expect(parsed.verdict).toBe('APTO');
    expect(parsed.blocksPush).toBe(false);
    expect(parsed).not.toHaveProperty('blockingSkips');

    const mdRes = await handleRunItv({ repoPath: '/tmp/demo', format: 'markdown', minCoverage: 80 }, runner);
    expect(mdRes.content[0]!.text).toContain('# Informe ITV de Código');
  });

  it('run_itv: identifies blocking skips in both JSON and structured content', async () => {
    const blockingSkips = [{ stationId: 'static-types', skipReasonCode: 'CONFIG_SKIPPED' }];
    const runner: InspectionRunner = {
      execute: vi.fn().mockResolvedValue({
        ...mockReport, verdict: 'DESFAVORABLE', blocksPush: true, blockingSkips
      })
    };
    const response = await handleRunItv({ repoPath: '/tmp/demo' }, runner);
    expect(response.structuredContent?.blockingSkips).toEqual(blockingSkips);
    expect(JSON.parse(response.content[0]!.text).blockingSkips).toEqual(blockingSkips);
  });

  it('get_security_checklist: returns OWASP security checklist and handles errors fail-safely', async () => {
    const okRunner: InspectionRunner = {
      execute: vi.fn().mockResolvedValue(mockReport)
    };
    const res = await handleSecurityChecklist({ repoPath: '/tmp/demo' }, okRunner);
    const parsed = JSON.parse(res.content[0]!.text);
    expect(parsed.checklist.scorePercent).toBe(100);
    expect(parsed.securityStation.status).toBe('pass');

    const failRunner: InspectionRunner = {
      execute: vi.fn().mockRejectedValue(new Error('Ruta no encontrada'))
    };
    const errRes = await handleRunItv({ repoPath: '/no-existe' }, failRunner);
    expect(errRes.isError).toBe(true);
    expect(errRes.content[0]!.text).toContain('Ruta no encontrada');

    const secErr = await handleSecurityChecklist({ repoPath: '/no-existe' }, failRunner);
    expect(secErr.isError).toBe(true);
  });

  it('declares accurate per-tool MCP safety annotations for all 5 tools and registers prompts/resources', () => {
    const serverSrc = readFileSync(path.resolve('src/interfaces/mcp/server.ts'), 'utf8');
    const expectedAnnotations: Record<
      string,
      { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean; openWorldHint: boolean }
    > = {
      list_itv_stations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      run_itv: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true
      },
      get_security_checklist: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      },
      prepare_domain_invariant_audit: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      audit_data_invariants: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true
      }
    };

    const toolBlocks = serverSrc.split('server.registerTool(').slice(1);
    expect(toolBlocks).toHaveLength(5);

    for (const [toolName, expected] of Object.entries(expectedAnnotations)) {
      const block = toolBlocks.find((chunk) => chunk.trimStart().startsWith(`'${toolName}'`));
      expect(block, `Missing registerTool block for ${toolName}`).toBeTruthy();
      expect(block).toContain(`readOnlyHint: ${String(expected.readOnlyHint)}`);
      expect(block).toContain(`destructiveHint: ${String(expected.destructiveHint)}`);
      expect(block).toContain(`idempotentHint: ${String(expected.idempotentHint)}`);
      expect(block).toContain(`openWorldHint: ${String(expected.openWorldHint)}`);
    }

    expect(serverSrc).toContain("'itv-pre-push-gate-skill'");
    expect(serverSrc).toContain("'itv-pre-push-gate'");
    expect(serverSrc).toContain("'audit_domain_invariants'");
  });

  it('isolates security-only inspection to Station 4 and skips data invariants when includeDataInvariants is false', async () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'itv-sec-only-'));
    try {
      writeFileSync(
        path.join(tmpDir, 'itv.invariants.json'),
        JSON.stringify({
          schemaVersion: '1.0.0',
          customCommand: 'echo should-not-run',
          datasets: [],
          rules: []
        })
      );
      const mockExecutor: CommandExecutor = {
        run: vi.fn().mockResolvedValue({
          command: 'mock',
          exitCode: 0,
          stdout: '',
          stderr: '',
          durationMs: 5,
          notFound: false,
          timedOut: false
        })
      };
      const runner = new RunItvInspection([new SecurityCvesStation()], mockExecutor, {
        includeDataInvariants: false
      });
      const res = await handleSecurityChecklist({ repoPath: tmpDir }, runner);
      expect(res.isError).toBeUndefined();
      const parsed = JSON.parse(res.content[0]!.text);
      expect(parsed.securityStation).toBeTruthy();
      expect(parsed.checklist).toBeTruthy();
      const calls = vi.mocked(mockExecutor.run).mock.calls;
      expect(calls.every(([cmd, args]) => cmd === 'git' && args[0] === 'ls-files')).toBe(true);
      expect(JSON.stringify(calls)).not.toContain('should-not-run');
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('exposes itv-pre-push-gate SKILL.md as MCP resource and MCP prompt (with optional repoPath and EU compliance)', async () => {
    const skillMd = await loadPrePushSkillMarkdown();
    expect(skillMd).toContain('name: itv-pre-push-gate');

    const fallbackMd = await loadPrePushSkillMarkdown(['/non-existent/SKILL.md']);
    expect(fallbackMd).toContain('ITV Pre-Push Quality & Security Gate');

    const resourceRes = await handleReadPrePushSkillResource();
    expect(resourceRes.contents[0]?.uri).toBe(SKILL_URI);
    expect(resourceRes.contents[0]?.mimeType).toBe('text/markdown');
    expect(resourceRes.contents[0]?.text).toContain('name: itv-pre-push-gate');

    const promptRes = await handlePrePushGatePrompt({
      repoPath: '/tmp/demo',
      compliance: 'eu'
    });
    expect(promptRes.messages[0]?.role).toBe('user');
    expect(promptRes.messages[0]?.content.text).toContain('name: itv-pre-push-gate');
    expect(promptRes.messages[0]?.content.text).toContain('/tmp/demo');
    expect(promptRes.messages[0]?.content.text).toContain('compliance: ["eu"]');
  });
});
