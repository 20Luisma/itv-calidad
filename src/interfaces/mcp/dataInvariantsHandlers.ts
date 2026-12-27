import { formatDataInvariantsAsMarkdown } from '../../application/FormatDataInvariantsMarkdown.js';
import { runDataInvariantsAudit } from '../../application/RunDataInvariantsAudit.js';
import { resolveLang, type SupportedLang } from '../../domain/i18n.js';
import type { CommandExecutor } from '../../domain/types.js';
import type { McpToolResponse } from './handlers.js';

export interface AuditDataInvariantsToolInput {
  repoPath: string;
  configFile?: string | undefined;
  lang?: SupportedLang | undefined;
  format?: 'json' | 'markdown' | undefined;
}

export async function handleAuditDataInvariants(
  input: AuditDataInvariantsToolInput,
  executor?: CommandExecutor
): Promise<McpToolResponse> {
  const lang = resolveLang(input.lang);
  try {
    const report = await runDataInvariantsAudit({
      repoPath: input.repoPath,
      lang,
      ...(input.configFile !== undefined ? { configFile: input.configFile } : {}),
      ...(executor !== undefined ? { executor } : {})
    });

    const text =
      input.format === 'markdown'
        ? formatDataInvariantsAsMarkdown(report)
        : JSON.stringify(report, null, 2);

    return {
      content: [{ type: 'text', text }],
      structuredContent: report as unknown as Record<string, unknown>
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
              ? `Error auditing data invariants: ${message}`
              : `Error auditando invariantes de datos: ${message}`
        }
      ]
    };
  }
}
