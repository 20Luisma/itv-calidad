import type { DomainAuditBrief } from '../domain/domainAudit.js';

export function formatDomainAuditBriefAsMarkdown(brief: DomainAuditBrief): string {
  const isEn = brief.lang === 'en';
  const lines: string[] = [];

  lines.push(
    isEn
      ? `# Domain Invariant Audit Brief — ${brief.repoName}`
      : `# Brief de Auditoría de Invariantes de Dominio — ${brief.repoName}`
  );
  lines.push('');
  lines.push(
    isEn
      ? `> Read-only analysis (0 API keys, 0 external LLMs). Do not modify or commit user files without explicit approval.`
      : `> Análisis de solo lectura (0 API keys, 0 LLMs externos). No modificar ni confirmar archivos sin aprobación explícita.`
  );
  lines.push('');
  lines.push(`- **${isEn ? 'Repository' : 'Repositorio'}:** \`${brief.repoPath}\``);
  lines.push(
    `- **${isEn ? 'Stack' : 'Stack'}:** ${brief.detectedStacks.join(', ')} (${isEn ? 'primary' : 'principal'}: \`${brief.primaryStack}\`)`
  );
  if (brief.gitBranch) {
    lines.push(`- **${isEn ? 'Git Branch' : 'Rama Git'}:** \`${brief.gitBranch}\``);
  }
  lines.push(
    `- **${isEn ? 'Detected Test Runner' : 'Runner de tests detectado'}:** ${brief.testRunner.name} (\`${brief.testRunner.command}\`)`
  );
  lines.push(
    `- **${isEn ? 'Limits' : 'Límites de lectura'}:** ${brief.limits.filesInspected}/${brief.limits.maxFiles} ${isEn ? 'files' : 'archivos'} · max ${brief.limits.maxBytesPerFile} B · ${brief.limits.filesTruncated} ${isEn ? 'truncated' : 'truncados'} · ${brief.limits.skippedByLimits} ${isEn ? 'skipped' : 'omitidos por límite'}`
  );
  lines.push(`- **Schema:** \`${brief.schemaVersion}\` · ${brief.generatedAt}`);
  lines.push('');

  lines.push(isEn ? '## Prioritized Files' : '## Archivos Priorizados');
  lines.push('');
  if (brief.files.length === 0) {
    lines.push(
      isEn
        ? '_No eligible source files were found within the read limits._'
        : '_No se encontraron archivos de código elegibles dentro de los límites de lectura._'
    );
  } else {
    lines.push(
      isEn
        ? '| File | Source | Size | Risks |'
        : '| Archivo | Origen | Tamaño | Riesgos |'
    );
    lines.push('|---|---|---:|---|');
    for (const file of brief.files) {
      const riskLabels =
        file.risks.length > 0
          ? file.risks.map((r) => `\`${r.category}\` (${r.severity})`).join(', ')
          : isEn
            ? 'none'
            : 'ninguno';
      const sizeLabel = `${file.byteSize} B${file.truncated ? (isEn ? ' (truncated)' : ' (truncado)') : ''}`;
      lines.push(`| \`${file.relativePath}\` | \`${file.source}\` | ${sizeLabel} | ${riskLabels} |`);
    }
  }
  lines.push('');

  lines.push(isEn ? '## Invariants Checklist' : '## Checklist de Invariantes');
  lines.push('');
  if (brief.invariantsChecklist.length === 0) {
    lines.push(
      isEn
        ? '_No heuristic domain risk patterns matched the inspected files._'
        : '_Ninguna heurística de riesgo de dominio coincidió con los archivos inspeccionados._'
    );
  } else {
    for (const item of brief.invariantsChecklist) {
      lines.push(`### \`${item.category}\` (${item.priority.toUpperCase()})`);
      lines.push(`- **${isEn ? 'Files' : 'Archivos'}:** ${item.files.map((f) => `\`${f}\``).join(', ')}`);
      lines.push(`- **${isEn ? 'Invariant' : 'Invariante'}:** ${item.invariant}`);
      lines.push(
        `- **${isEn ? 'Synthetic test proposal' : 'Prueba sintética propuesta'}:** ${item.adversarialTestProposal}`
      );
      lines.push('');
    }
  }

  lines.push(isEn ? '## Reproducible Report Template' : '## Plantilla de Informe Reproducible');
  lines.push('');
  lines.push(`\`${brief.reportTemplate.format}\``);
  lines.push('');
  for (const rule of brief.reportTemplate.antiHallucinationRules) {
    lines.push(`- ${rule}`);
  }
  lines.push('');

  lines.push(isEn ? '## Guided Agent Workflow' : '## Flujo Guiado para el Agente');
  lines.push('');
  brief.agentWorkflowSteps.forEach((step, idx) => {
    lines.push(`${idx + 1}. ${step}`);
  });
  lines.push('');

  if (brief.suggestedInvariantsDraft) {
    const draft = brief.suggestedInvariantsDraft;
    lines.push(
      isEn
        ? '## Suggested `itv.invariants.json` Draft'
        : '## Borrador Sugerido de `itv.invariants.json`'
    );
    lines.push('');
    lines.push(
      isEn
        ? `- Existing config: \`${String(draft.hasExistingConfig)}\` · Signals: ${draft.detectedSignals.join(', ')}`
        : `- Config existente: \`${String(draft.hasExistingConfig)}\` · Señales: ${draft.detectedSignals.join(', ')}`
    );
    lines.push('```json');
    lines.push(JSON.stringify(draft.draftConfig, null, 2));
    lines.push('```');
    lines.push('');
  }

  return lines.join('\n');
}
