import type { Finding, FindingSeverity, InspectionReport, StationId } from '../domain/types.js';

export type SarifLevel = 'error' | 'warning' | 'note';

export interface SarifRule {
  readonly id: string;
  readonly name: string;
  readonly shortDescription: { readonly text: string };
  readonly help: { readonly text: string };
  readonly defaultConfiguration: { readonly level: SarifLevel };
  readonly properties: { readonly station: StationId | 'data-invariants' };
}

export interface SarifPhysicalLocation {
  readonly artifactLocation: { readonly uri: string };
  readonly region?: { readonly startLine: number };
}

export interface SarifResult {
  readonly ruleId: string;
  readonly level: SarifLevel;
  readonly message: { readonly text: string };
  readonly locations?: readonly { readonly physicalLocation: SarifPhysicalLocation }[];
}

export interface SarifLog {
  readonly $schema: 'https://json.schemastore.org/sarif-2.1.0.json';
  readonly version: '2.1.0';
  readonly runs: readonly [
    {
      readonly tool: {
        readonly driver: {
          readonly name: 'ITV Code Gate';
          readonly informationUri: 'https://github.com/20Luisma/itv-calidad';
          readonly semanticVersion: string;
          readonly rules: readonly SarifRule[];
        };
      };
      readonly results: readonly SarifResult[];
    }
  ];
}

function mapSeverityToSarifLevel(severity: FindingSeverity): SarifLevel {
  if (severity === 'error') return 'error';
  if (severity === 'warning') return 'warning';
  return 'note';
}

function toRuleSlug(title: string): string {
  const normalized = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return normalized || 'finding';
}

function normalizeArtifactUri(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/^\.\//, '');
}

function buildLocation(
  finding: Finding
): readonly { readonly physicalLocation: SarifPhysicalLocation }[] | undefined {
  if (!finding.file) return undefined;
  const uri = normalizeArtifactUri(finding.file);
  const physicalLocation: SarifPhysicalLocation = {
    artifactLocation: { uri },
    ...(finding.line && finding.line > 0 ? { region: { startLine: finding.line } } : {})
  };
  return [{ physicalLocation }];
}

export function exportReportAsSarif(report: InspectionReport, toolVersion = '1.7.0'): SarifLog {
  const rulesById = new Map<string, SarifRule>();
  const results: SarifResult[] = [];

  for (const station of report.stations) {
    for (const finding of station.findings) {
      const ruleId = `itv/${station.id}/${toRuleSlug(finding.title)}`;
      const level = mapSeverityToSarifLevel(finding.severity);

      if (!rulesById.has(ruleId)) {
        rulesById.set(ruleId, {
          id: ruleId,
          name: finding.title,
          shortDescription: { text: finding.title },
          help: { text: finding.howToFix },
          defaultConfiguration: { level },
          properties: { station: station.id }
        });
      }

      const locations = buildLocation(finding);
      results.push({
        ruleId,
        level,
        message: { text: `${finding.title}: ${finding.reason} | Fix: ${finding.howToFix}` },
        ...(locations ? { locations } : {})
      });
    }
  }

  if (report.dataInvariants) {
    for (const finding of report.dataInvariants.findings) {
      const ruleId = `itv/data-invariants/${toRuleSlug(finding.title)}`;
      const level = mapSeverityToSarifLevel(finding.severity);
      if (!rulesById.has(ruleId)) {
        rulesById.set(ruleId, {
          id: ruleId,
          name: finding.title,
          shortDescription: { text: finding.title },
          help: { text: finding.howToFix },
          defaultConfiguration: { level },
          properties: { station: 'data-invariants' }
        });
      }
      const locations = buildLocation(finding);
      results.push({
        ruleId,
        level,
        message: { text: `${finding.title}: ${finding.reason} | Fix: ${finding.howToFix}` },
        ...(locations ? { locations } : {})
      });
    }
  }

  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'ITV Code Gate',
            informationUri: 'https://github.com/20Luisma/itv-calidad',
            semanticVersion: toolVersion,
            rules: [...rulesById.values()]
          }
        },
        results
      }
    ]
  };
}

export function exportReportAsSarifJson(report: InspectionReport, toolVersion = '1.7.0'): string {
  return JSON.stringify(exportReportAsSarif(report, toolVersion), null, 2);
}
