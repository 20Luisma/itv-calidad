import type { DataInvariantsReport } from '../domain/dataInvariants.js';

export function formatDataInvariantsAsMarkdown(report: DataInvariantsReport): string {
  const isEn = report.lang === 'en';
  const lines: string[] = [];

  lines.push(
    isEn ? '# Data & Business Invariants Report' : '# Informe de Invariantes de Datos y Negocio'
  );
  lines.push('');
  lines.push(
    `- **${isEn ? 'Status' : 'Estado'}:** ${report.status.toUpperCase()} (${report.blocksPush ? (isEn ? 'BLOCKS PUSH' : 'BLOQUEA PUSH') : isEn ? 'READY FOR PUSH' : 'APTO PARA PUSH'})`
  );
  if (report.configFile) {
    lines.push(`- **Config:** \`${report.configFile}\``);
  }
  lines.push(
    `- **${isEn ? 'Summary' : 'Resumen'}:** ${report.summary.passed} ${isEn ? 'passed' : 'aptas'} · ${report.summary.warnings} ${isEn ? 'warnings' : 'observaciones'} · ${report.summary.errors} ${isEn ? 'errors' : 'errores'} (${report.summary.datasetsLoaded} datasets, ${report.summary.totalRecords} ${isEn ? 'records' : 'registros'})`
  );
  lines.push(`- **${isEn ? 'Duration' : 'Duración'}:** ${report.durationMs} ms`);
  lines.push('');

  if (report.rules.length > 0) {
    lines.push(
      isEn
        ? '| Rule | Type | Dataset | Severity | Status | Detail |'
        : '| Regla | Tipo | Dataset | Severidad | Estado | Detalle |'
    );
    lines.push('|---|---|---|---|---|---|');
    for (const r of report.rules) {
      lines.push(
        `| \`${r.id}\` | \`${r.type}\` | \`${r.dataset}\` | \`${r.severity}\` | ${r.status.toUpperCase()} | ${r.message} |`
      );
    }
    lines.push('');
  }

  if (report.customCommand) {
    lines.push(
      isEn ? '## Custom Invariants Script' : '## Script Personalizado de Invariantes'
    );
    lines.push(
      `- **${isEn ? 'Command' : 'Comando'}:** \`${report.customCommand.command}\` — **${report.customCommand.status.toUpperCase()}** (${report.customCommand.durationMs} ms)`
    );
    lines.push(`- **${isEn ? 'Summary' : 'Resumen'}:** ${report.customCommand.summary}`);
    lines.push('');
  }

  if (report.findings.length > 0) {
    lines.push(isEn ? '## Findings' : '## Hallazgos');
    lines.push('');
    for (const f of report.findings) {
      const loc = f.file ? ` (\`${f.file}\`)` : '';
      lines.push(`- **[${f.severity.toUpperCase()}] ${f.title}**${loc}: ${f.reason}`);
      lines.push(`  - *${isEn ? 'Fix' : 'Solución'}:* ${f.howToFix}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}
