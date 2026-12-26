import { formatDomainAuditBriefAsMarkdown } from '../../application/FormatDomainAuditMarkdown.js';
import { prepareDomainAuditBrief } from '../../application/PrepareDomainAuditBrief.js';
import { resolveLang, type SupportedLang } from '../../domain/i18n.js';
import type { CommandExecutor } from '../../domain/types.js';
import type { McpToolResponse } from './handlers.js';

export interface PrepareDomainAuditToolInput {
  repoPath: string;
  lang?: SupportedLang | undefined;
  format?: 'json' | 'markdown' | undefined;
  maxFiles?: number | undefined;
  maxBytesPerFile?: number | undefined;
  diffBase?: string | undefined;
}

export async function handlePrepareDomainInvariantAudit(
  input: PrepareDomainAuditToolInput,
  executor?: CommandExecutor
): Promise<McpToolResponse> {
  const lang = resolveLang(input.lang);
  try {
    const brief = await prepareDomainAuditBrief({
      repoPath: input.repoPath,
      lang,
      ...(input.maxFiles !== undefined ? { maxFiles: input.maxFiles } : {}),
      ...(input.maxBytesPerFile !== undefined ? { maxBytesPerFile: input.maxBytesPerFile } : {}),
      ...(input.diffBase !== undefined ? { diffBase: input.diffBase } : {}),
      ...(executor !== undefined ? { executor } : {})
    });

    const text =
      input.format === 'markdown'
        ? formatDomainAuditBriefAsMarkdown(brief)
        : JSON.stringify(brief, null, 2);

    return {
      content: [{ type: 'text', text }],
      structuredContent: brief as unknown as Record<string, unknown>
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text:
            lang === 'en'
              ? `Error preparing domain invariant audit brief: ${message}`
              : `Error preparando el brief de auditoría de invariantes de dominio: ${message}`
        }
      ]
    };
  }
}

export function handleAuditDomainInvariantsPrompt(
  args: { repoPath?: string | undefined; lang?: SupportedLang | undefined } = {}
): {
  description: string;
  messages: Array<{ role: 'user'; content: { type: 'text'; text: string } }>;
} {
  const lang = resolveLang(args.lang);
  const trimmedPath = args.repoPath?.trim();
  const targetInstructionEs = trimmedPath
    ? `sobre el repositorio \`${trimmedPath}\``
    : 'sobre el repositorio actual';
  const targetInstructionEn = trimmedPath
    ? `on the repository \`${trimmedPath}\``
    : 'on the current repository';

  if (lang === 'en') {
    return {
      description:
        'Guided read-only adversarial audit of domain invariants using the project native test runner (0 API keys).',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              `Run a read-only domain invariant adversarial audit ${targetInstructionEn}:`,
              '',
              `1. Call MCP tool \`prepare_domain_invariant_audit\` with \`lang: "en"\`${trimmedPath ? ` and \`repoPath: "${trimmedPath}"\`` : ''}.`,
              '2. Read the prioritized files and `invariantsChecklist` returned by the tool without modifying source files.',
              '3. Design deterministic adversarial synthetic tests (e.g., 3-point geometric proximity / overlap double-counting, rounding/division/UTC date boundaries, negative anti-IDOR ownership checks, null/zero/empty inputs).',
              '4. Execute them solely with the detected `testRunner.command`. Do not invent or assume failures.',
              '5. Report only actually reproduced failures using the template: `Input -> Expected -> Actual -> Determinism`.',
              '6. Do not modify or commit any production source code without explicit user approval.'
            ].join('\n')
          }
        }
      ]
    };
  }

  return {
    description:
      'Auditoría guiada adversaria de invariantes de dominio en solo lectura con el runner nativo del proyecto (0 API keys).',
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: [
            `Ejecuta una auditoría adversaria de invariantes de dominio en solo lectura ${targetInstructionEs}:`,
            '',
            `1. Invoca la herramienta MCP \`prepare_domain_invariant_audit\` con \`lang: "es"\`${trimmedPath ? ` y \`repoPath: "${trimmedPath}"\`` : ''}.`,
            '2. Lee los archivos priorizados y el listado `invariantsChecklist` sin modificar el código fuente.',
            '3. Diseña pruebas sintéticas adversarias deterministas (p. ej., 3 puntos para proximidad geométrica / doble contabilización, fronteras de redondeos/división/fechas UTC, pruebas negativas anti-IDOR y entradas nulas/vacías/cero).',
            '4. Ejecútalas únicamente con el comando `testRunner.command` detectado. No inventes ni supongas fallos.',
            '5. Reporta únicamente fallos reproducidos realmente con la plantilla: `Entrada -> Esperado -> Obtenido -> Determinismo`.',
            '6. No modifiques ni confirmes archivos productivos sin aprobación explícita del usuario.'
          ].join('\n')
        }
      }
    ]
  };
}
