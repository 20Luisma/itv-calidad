import type { DataInvariantsReport } from './dataInvariants.js';

export type StackKind = 'node' | 'php' | 'python' | 'dotnet' | 'go' | 'flutter' | 'rust' | 'unknown';

export type StationId =
  | 'syntax-config'
  | 'static-types'
  | 'tests-coverage'
  | 'security-cves'
  | 'e2e-browser'
  | 'accessibility-ui'
  | 'code-health-observability';

export type StationStatus = 'pass' | 'warn' | 'fail' | 'skipped';

export const SKIP_REASON_CODES = [
  'CONFIG_SKIPPED',
  'NOT_APPLICABLE_STACK',
  'NO_SUITE_CONFIGURED',
  'TOOL_NOT_FOUND',
  'READ_ONLY_FS',
  'OFFLINE_OR_NO_LOCKFILE'
] as const;

export type SkipReasonCode = (typeof SKIP_REASON_CODES)[number];

export type FindingSeverity = 'error' | 'warning' | 'info';

export type InspectionVerdict = 'APTO' | 'APTO_CON_OBSERVACIONES' | 'DESFAVORABLE';

export type ComplianceProfile = 'eu';

export interface LegalChecksConfig {
  readonly enabled?: boolean;
  readonly failOnFindings?: boolean;
  readonly requireLegalFiles?: boolean;
}

export interface RuleException {
  readonly ruleId: string;
  readonly file?: string;
  readonly reason: string;
}

export interface Finding {
  readonly severity: FindingSeverity;
  readonly ruleId?: string;
  readonly title: string;
  readonly file?: string;
  readonly line?: number;
  readonly reason: string;
  readonly howToFix: string;
}

export interface DidacticInfo {
  readonly whatItChecks: string;
  readonly whyItMatters: string;
  readonly toolsByStack: string;
}

export interface StationMetadata {
  readonly id: StationId;
  readonly order: number;
  readonly name: string;
  readonly shortName: string;
  readonly didactic: DidacticInfo;
}

export type ChecklistCategory = 'automated' | 'operational';

export type ChecklistStatus = 'pass' | 'warn' | 'fail' | 'manual';

export interface SecurityChecklistItem {
  readonly id: string;
  readonly category: ChecklistCategory;
  readonly title: string;
  readonly standardRef: string;
  readonly status: ChecklistStatus;
  readonly detail: string;
  readonly recommendation: string;
}

export interface SecurityChecklistReport {
  readonly generatedAt: string;
  readonly disclaimer: string;
  readonly automatedPassed: number;
  readonly automatedTotal: number;
  readonly scorePercent: number;
  readonly items: readonly SecurityChecklistItem[];
}

export interface ExternalIntegrationLink {
  readonly provider: 'sonarcloud' | 'sentry' | 'github';
  readonly label: string;
  readonly url: string;
  readonly status: 'connected' | 'not-configured' | 'error';
  readonly summary: string;
}

export interface StationResult {
  readonly id: StationId;
  readonly order: number;
  readonly name: string;
  readonly shortName: string;
  readonly didacticExplanation: string;
  readonly whyItMatters: string;
  readonly command: string;
  readonly status: StationStatus;
  readonly skipReasonCode?: SkipReasonCode;
  readonly durationMs: number;
  readonly summary: string;
  readonly rawOutput: string;
  readonly findings: readonly Finding[];
  readonly metrics?: Readonly<Record<string, number | string>>;
  readonly securityChecklist?: SecurityChecklistReport;
  readonly externalLinks?: readonly ExternalIntegrationLink[];
}

export interface RepoStack {
  readonly repoPath: string;
  readonly repoName: string;
  readonly primaryStack: StackKind;
  readonly detectedStacks: readonly StackKind[];
  readonly hasTypeScript: boolean;
  readonly hasPackageJson: boolean;
  readonly hasComposerJson: boolean;
  readonly hasPythonProject: boolean;
  readonly hasDotnetProject?: boolean;
  readonly hasGoProject?: boolean;
  readonly hasFlutterProject?: boolean;
  readonly hasRustProject?: boolean;
  readonly hasPlaywright: boolean;
  readonly hasAccessibilityTooling: boolean;
  readonly packageScripts: Readonly<Record<string, string>>;
  readonly composerScripts: Readonly<Record<string, string>>;
  readonly gitBranch?: string;
}

export interface InspectionOptions {
  readonly repoPath: string;
  readonly slowMotionMs?: number;
  readonly minCoverage?: number;
  readonly commandTimeoutMs?: number;
  readonly targetUrl?: string;
  readonly compliance?: readonly ComplianceProfile[];
  readonly legalChecks?: LegalChecksConfig;
  readonly ruleExceptions?: readonly RuleException[];
  readonly signal?: AbortSignal;
}

export interface InspectionSummary {
  readonly total: number;
  readonly passed: number;
  readonly warned: number;
  readonly failed: number;
  readonly skipped: number;
}

export type InspectionScopeLevel = 'full' | 'partial' | 'diagnostic-only';

export interface InspectionScope {
  readonly level: InspectionScopeLevel;
  readonly label: string;
  readonly evaluatedStations: number;
  readonly totalStations: number;
  readonly confidencePercent: number;
  readonly missingCriticalLayers: readonly string[];
  readonly note: string;
}

export interface InspectionReport {
  readonly schemaVersion: string;
  readonly inspectionId: string;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly totalDurationMs: number;
  readonly verdict: InspectionVerdict;
  readonly blocksPush: boolean;
  readonly blockingSkips?: readonly {
    readonly stationId: StationId;
    readonly skipReasonCode: SkipReasonCode;
  }[];
  readonly stack: RepoStack;
  readonly summary: InspectionSummary;
  readonly scope?: InspectionScope;
  readonly stations: readonly StationResult[];
  readonly securityChecklist?: SecurityChecklistReport;
  readonly dataInvariants?: DataInvariantsReport;
}

export type InspectionEvent =
  | {
      readonly type: 'inspection:start';
      readonly inspectionId: string;
      readonly stack: RepoStack;
      readonly totalStations: number;
      readonly slowMotionMs: number;
    }
  | {
      readonly type: 'station:start';
      readonly inspectionId: string;
      readonly station: StationMetadata;
    }
  | {
      readonly type: 'station:complete';
      readonly inspectionId: string;
      readonly result: StationResult;
    }
  | {
      readonly type: 'inspection:complete';
      readonly inspectionId: string;
      readonly report: InspectionReport;
    }
  | {
      readonly type: 'inspection:error';
      readonly inspectionId: string;
      readonly message: string;
    };

export type InspectionEventListener = (event: InspectionEvent) => void;

export interface CommandRunOptions {
  readonly cwd: string;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
  readonly env?: Readonly<Record<string, string>>;
}

export interface CommandResult {
  readonly command: string;
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly durationMs: number;
  readonly timedOut: boolean;
  readonly notFound: boolean;
}

export interface CommandExecutor {
  run(
    binary: string,
    args: readonly string[],
    options: CommandRunOptions
  ): Promise<CommandResult>;
}

export interface StationContext {
  readonly repoPath: string;
  readonly stack: RepoStack;
  readonly minCoverage: number;
  readonly commandTimeoutMs: number;
  readonly executor: CommandExecutor;
  readonly targetUrl?: string;
  readonly compliance?: readonly ComplianceProfile[];
  readonly legalChecks?: LegalChecksConfig;
  readonly ruleExceptions?: readonly RuleException[];
  readonly signal?: AbortSignal;
}

export interface StationRunner {
  readonly metadata: StationMetadata;
  run(context: StationContext): Promise<StationResult>;
}
