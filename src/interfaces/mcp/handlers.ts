import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportReportAsMarkdown } from '../../application/ExportReportMarkdown.js';
import { RunItvInspection } from '../../application/RunItvInspection.js';
import { getCoreLabels, resolveLang, type SupportedLang } from '../../domain/i18n.js';
import type { ComplianceProfile, InspectionReport } from '../../domain/types.js';
import { loadLocalEnv } from '../../infrastructure/config/loadDotEnv.js';
import { SafeCommandExecutor } from '../../infrastructure/exec/SafeCommandExecutor.js';
import { SecurityCvesStation } from '../../infrastructure/stations/SecurityCvesStation.js';
import { createDefaultStations } from '../../infrastructure/stations/index.js';

export interface RunItvInput {
  repoPath?: string | undefined;
  minCoverage?: number | undefined;
  targetUrl?: string | undefined;
  format?: 'json' | 'markdown' | undefined;
  lang?: SupportedLang | undefined;
  compliance?: readonly ComplianceProfile[] | undefined;
}

export interface McpToolResponse {
  [key: string]: unknown;
  content: Array<{ type: 'text'; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

export type InspectionRunner = {
  execute: (input: {
    repoPath: string;
    slowMotionMs?: number;
    minCoverage?: number;
    targetUrl?: string;
    compliance?: readonly ComplianceProfile[];
  }) => Promise<InspectionReport>;
};

function createDefaultRunner(): InspectionRunner {
  loadLocalEnv();
  return new RunItvInspection(createDefaultStations(), new SafeCommandExecutor());
}

function createSecurityChecklistRunner(): InspectionRunner {
  loadLocalEnv();
  return new RunItvInspection([new SecurityCvesStation()], new SafeCommandExecutor(), {
    includeDataInvariants: false
  });
}

export const SKILL_URI = 'skill://itv-calidad/itv-pre-push-gate/SKILL.md';

const __handlersDir = path.dirname(fileURLToPath(import.meta.url));

const FALLBACK_SKILL_MD = [
  '# ITV Pre-Push Quality & Security Gate (`itv-calidad`)',
  '',
  'Run `run_itv` on the target repository before `git push`, opening a Pull Request, or tagging a release.',
  '- Block push on `DESFAVORABLE` (Stations 1–4).',
  '- Report warnings (`OBSERVACIONES`) concisely without reading or printing secret values.'
].join('\n');

export async function loadPrePushSkillMarkdown(
  candidates?: readonly string[]
): Promise<string> {
  const paths = candidates ?? [
    path.resolve(__handlersDir, '../../../skills/itv-pre-push-gate/SKILL.md'),
    path.resolve(process.cwd(), 'skills/itv-pre-push-gate/SKILL.md')
  ];
  for (const filePath of paths) {
    try {
      const content = await readFile(filePath, 'utf8');
      if (content.trim().length > 0) return content;
    } catch {
      // probar siguiente ruta candidata
    }
  }
  return FALLBACK_SKILL_MD;
}

export async function handleReadPrePushSkillResource(
  skillLoader: () => Promise<string> = () => loadPrePushSkillMarkdown()
): Promise<{
  contents: Array<{ uri: string; mimeType: string; text: string }>;
}> {
  const text = await skillLoader();
  return {
    contents: [
      {
        uri: SKILL_URI,
        mimeType: 'text/markdown',
        text
      }
    ]
  };
}

export async function handlePrePushGatePrompt(
  args: { repoPath?: string | undefined; compliance?: 'eu' | undefined } = {},
  skillLoader: () => Promise<string> = () => loadPrePushSkillMarkdown()
): Promise<{
  description: string;
  messages: Array<{ role: 'user'; content: { type: 'text'; text: string } }>;
}> {
  const skillMarkdown = await skillLoader();
  const targetLine = args.repoPath?.trim()
    ? `\n\nTarget repository path: \`${args.repoPath.trim()}\``
    : '';
  const complianceLine =
    args.compliance === 'eu'
      ? '\nEnable optional EU technical compliance profile (`compliance: ["eu"]`).'
      : '';

  return {
    description:
      'Run the deterministic 7-station ITV Code Gate before git push, Pull Request, or release.',
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `${skillMarkdown}${targetLine}${complianceLine}`
        }
      }
    ]
  };
}

export function handleListStations(): McpToolResponse {
  const stations = createDefaultStations().map((s) => ({
    id: s.metadata.id,
    order: s.metadata.order,
    name: s.metadata.name,
    shortName: s.metadata.shortName,
    whatItChecks: s.metadata.didactic.whatItChecks,
    whyItMatters: s.metadata.didactic.whyItMatters
  }));

  return {
    content: [{ type: 'text', text: JSON.stringify({ totalStations: stations.length, stations }, null, 2) }],
    structuredContent: { totalStations: stations.length, stations }
  };
}

export async function handleRunItv(
  input: RunItvInput,
  runner: InspectionRunner = createDefaultRunner()
): Promise<McpToolResponse> {
  const lang = resolveLang(input.lang);
  const trimmedPath = input.repoPath?.trim();
  if (!trimmedPath) {
    const defaultRepoPath = process.cwd();
    return {
      content: [
        {
          type: 'text',
          text: getCoreLabels(lang).idleCockpitMsg(defaultRepoPath)
        }
      ],
      structuredContent: {
        mode: 'idle',
        defaultRepoPath
      }
    };
  }

  try {
    const report = await runner.execute({
      repoPath: trimmedPath,
      slowMotionMs: 0,
      minCoverage: input.minCoverage ?? 75,
      ...(input.targetUrl ? { targetUrl: input.targetUrl } : {}),
      ...(input.compliance && input.compliance.length > 0 ? { compliance: input.compliance } : {})
    });

    const structuredPayload = {
      mode: 'report',
      verdict: report.verdict,
      blocksPush: report.blocksPush,
      ...(report.blockingSkips ? { blockingSkips: report.blockingSkips } : {}),
      repoName: report.stack.repoName,
      repoPath: report.stack.repoPath,
      primaryStack: report.stack.primaryStack,
      gitBranch: report.stack.gitBranch,
      totalDurationMs: report.totalDurationMs,
      summary: report.summary,
      ...(report.scope ? { scope: report.scope } : {}),
      ...(report.dataInvariants ? { dataInvariants: report.dataInvariants } : {}),
      securityChecklist: report.securityChecklist,
      stations: report.stations.map((s) => ({
        id: s.id,
        order: s.order,
        name: s.name,
        shortName: s.shortName,
        status: s.status,
        ...(s.skipReasonCode ? { skipReasonCode: s.skipReasonCode } : {}),
        durationMs: s.durationMs,
        summary: s.summary,
        findings: s.findings,
        ...(s.externalLinks ? { externalLinks: s.externalLinks } : {})
      }))
    };

    const text =
      input.format === 'markdown'
        ? exportReportAsMarkdown(report, lang)
        : JSON.stringify(structuredPayload, null, 2);

    return {
      content: [{ type: 'text', text }],
      structuredContent: structuredPayload
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      isError: true,
      content: [{ type: 'text', text: `Error ejecutando ITV de Código: ${message}` }]
    };
  }
}

export async function handleSecurityChecklist(
  input: { repoPath: string },
  runner: InspectionRunner = createSecurityChecklistRunner()
): Promise<McpToolResponse> {
  try {
    const report = await runner.execute({
      repoPath: input.repoPath,
      slowMotionMs: 0,
      minCoverage: 75
    });

    const securityStation = report.stations.find((s) => s.order === 4);
    const payload = {
      repoName: report.stack.repoName,
      verdict: report.verdict,
      securityStation: securityStation
        ? {
            status: securityStation.status,
            summary: securityStation.summary,
            findings: securityStation.findings
          }
        : null,
      checklist: report.securityChecklist ?? null
    };

    return {
      content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
      structuredContent: payload
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      isError: true,
      content: [{ type: 'text', text: `Error generando checklist de seguridad: ${message}` }]
    };
  }
}
