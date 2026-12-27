import type { SuggestedDataInvariantsDraft } from './dataInvariants.js';
import type { SupportedLang } from './i18n.js';
import type { StackKind } from './types.js';

export const DOMAIN_AUDIT_SCHEMA_VERSION = '1.0.0' as const;

export const DOMAIN_RISK_CATEGORIES = [
  'geospatial-proximity',
  'rounding-division-dates',
  'authorization-idor',
  'aggregation-double-count',
  'null-error-handling'
] as const;

export type DomainRiskCategory = (typeof DOMAIN_RISK_CATEGORIES)[number];

export type TestRunnerKind =
  | 'vitest'
  | 'jest'
  | 'node-test'
  | 'pytest'
  | 'phpunit'
  | 'go-test'
  | 'flutter-test'
  | 'dotnet-test'
  | 'unknown';

export interface DetectedTestRunner {
  readonly kind: TestRunnerKind;
  readonly name: string;
  readonly command: string;
  readonly detectedFrom: string;
}

export interface DomainRiskMatch {
  readonly category: DomainRiskCategory;
  readonly severity: 'high' | 'medium';
  readonly signals: readonly string[];
  readonly invariantToAttack: string;
  readonly syntheticTestProposal: string;
}

export type DomainAuditFileSource = 'git-diff' | 'domain-dir' | 'fallback-code';

export interface DomainAuditFileBrief {
  readonly relativePath: string;
  readonly source: DomainAuditFileSource;
  readonly byteSize: number;
  readonly lineCount: number;
  readonly truncated: boolean;
  readonly risks: readonly DomainRiskMatch[];
}

export interface DomainInvariantChecklistItem {
  readonly category: DomainRiskCategory;
  readonly priority: 'high' | 'medium';
  readonly files: readonly string[];
  readonly invariant: string;
  readonly adversarialTestProposal: string;
}

export interface DomainAuditReportTemplate {
  readonly format: string;
  readonly requiredFields: readonly string[];
  readonly antiHallucinationRules: readonly string[];
}

export interface DomainAuditLimits {
  readonly maxFiles: number;
  readonly maxBytesPerFile: number;
  readonly filesInspected: number;
  readonly filesTruncated: number;
  readonly skippedByLimits: number;
}

export interface DomainAuditSummary {
  readonly prioritizedFilesCount: number;
  readonly gitDiffFilesCount: number;
  readonly riskCategoriesDetected: readonly DomainRiskCategory[];
  readonly totalRiskSignals: number;
}

export interface DomainAuditBrief {
  readonly schemaVersion: typeof DOMAIN_AUDIT_SCHEMA_VERSION;
  readonly generatedAt: string;
  readonly lang: SupportedLang;
  readonly readOnly: true;
  readonly repoName: string;
  readonly repoPath: string;
  readonly primaryStack: StackKind;
  readonly detectedStacks: readonly StackKind[];
  readonly gitBranch?: string;
  readonly diffBase?: string;
  readonly testRunner: DetectedTestRunner;
  readonly limits: DomainAuditLimits;
  readonly summary: DomainAuditSummary;
  readonly files: readonly DomainAuditFileBrief[];
  readonly invariantsChecklist: readonly DomainInvariantChecklistItem[];
  readonly reportTemplate: DomainAuditReportTemplate;
  readonly agentWorkflowSteps: readonly string[];
  readonly suggestedInvariantsDraft?: SuggestedDataInvariantsDraft;
}
