import { randomUUID } from 'node:crypto';
import { buildInspectionReport, createStationResult } from '../domain/report.js';
import type {
  CommandExecutor,
  InspectionEventListener,
  InspectionOptions,
  InspectionReport,
  StationContext,
  StationId,
  StationResult,
  StationRunner
} from '../domain/types.js';
import { loadRepoItvConfig } from '../infrastructure/config/loadRepoItvConfig.js';
import { hasDataInvariantsConfig } from '../infrastructure/config/loadDataInvariantsConfig.js';
import { detectRepoStack } from './DetectRepoStack.js';
import { runDataInvariantsAudit } from './RunDataInvariantsAudit.js';

const DEFAULT_SLOW_MOTION_MS = 900;
const DEFAULT_MIN_COVERAGE = 75;
const DEFAULT_COMMAND_TIMEOUT_MS = 120_000;

async function delayWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return;
  if (signal?.aborted) {
    throw new Error('Inspección cancelada por el usuario.');
  }

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      cleanup();
      reject(new Error('Inspección cancelada por el usuario.'));
    };

    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
    };

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export class RunItvInspection {
  constructor(
    private readonly stations: readonly StationRunner[],
    private readonly executor: CommandExecutor,
    private readonly options: { readonly includeDataInvariants?: boolean } = {}
  ) {}

  async execute(
    options: InspectionOptions,
    onEvent?: InspectionEventListener
  ): Promise<InspectionReport> {
    const inspectionId = randomUUID();
    const slowMotionMs = options.slowMotionMs ?? DEFAULT_SLOW_MOTION_MS;
    const startedAt = new Date();

    try {
      const stack = await detectRepoStack(options.repoPath);
      const { config: repoConfig, sourceFile } = await loadRepoItvConfig(stack.repoPath);

      const minCoverage = options.minCoverage ?? repoConfig.minCoverage ?? DEFAULT_MIN_COVERAGE;
      const commandTimeoutMs =
        options.commandTimeoutMs ?? repoConfig.commandTimeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS;
      const effectiveTargetUrl = options.targetUrl ?? repoConfig.targetUrl;
      const effectiveCompliance =
        options.compliance && options.compliance.length > 0
          ? options.compliance
          : repoConfig.compliance;
      const effectiveLegalChecks = options.legalChecks ?? repoConfig.legalChecks;
      const effectiveRuleExceptions = options.ruleExceptions ?? repoConfig.ruleExceptions;
      const skipStations = new Set<StationId>(repoConfig.skipStations ?? []);

      onEvent?.({
        type: 'inspection:start',
        inspectionId,
        stack,
        totalStations: this.stations.length,
        slowMotionMs
      });

      const results: StationResult[] = [];
      const context: StationContext = {
        repoPath: stack.repoPath,
        stack,
        minCoverage,
        commandTimeoutMs,
        executor: this.executor,
        ...(effectiveTargetUrl ? { targetUrl: effectiveTargetUrl } : {}),
        ...(effectiveCompliance && effectiveCompliance.length > 0
          ? { compliance: effectiveCompliance }
          : {}),
        ...(effectiveLegalChecks ? { legalChecks: effectiveLegalChecks } : {}),
        ...(effectiveRuleExceptions && effectiveRuleExceptions.length > 0
          ? { ruleExceptions: effectiveRuleExceptions }
          : {}),
        ...(options.signal ? { signal: options.signal } : {})
      };

      for (const station of this.stations) {
        if (options.signal?.aborted) {
          throw new Error('Inspección cancelada por el usuario.');
        }

        onEvent?.({
          type: 'station:start',
          inspectionId,
          station: station.metadata
        });

        // Pausa didáctica breve al entrar en la estación para efecto "cámara lenta"
        if (slowMotionMs > 0) {
          await delayWithAbort(Math.round(slowMotionMs * 0.45), options.signal);
        }

        const result = skipStations.has(station.metadata.id)
          ? createStationResult({
              metadata: station.metadata,
              command: `Omitida por ${sourceFile ?? 'itv.config.json'}`,
              status: 'skipped',
              skipReasonCode: 'CONFIG_SKIPPED',
              durationMs: 0,
              summary: `Estación omitida explícitamente en ${sourceFile ?? 'itv.config.json'}.`,
              rawOutput: `Configuración skipStations en ${sourceFile ?? 'itv.config.json'}.`
            })
          : await station.run(context);
        results.push(result);

        onEvent?.({
          type: 'station:complete',
          inspectionId,
          result
        });

        if (slowMotionMs > 0) {
          await delayWithAbort(Math.round(slowMotionMs * 0.55), options.signal);
        }
      }

      const shouldRunDataInvariants = this.options.includeDataInvariants ?? true;
      const dataInvariants =
        shouldRunDataInvariants && (await hasDataInvariantsConfig(stack.repoPath))
          ? await runDataInvariantsAudit({
              repoPath: stack.repoPath,
              stack,
              executor: this.executor,
              commandTimeoutMs,
              ...(repoConfig.lang ? { lang: repoConfig.lang } : {}),
              ...(options.signal ? { signal: options.signal } : {})
            })
          : undefined;

      const report = buildInspectionReport({
        inspectionId,
        startedAt,
        finishedAt: new Date(),
        stack,
        stations: results,
        failOnSkipReasons: repoConfig.failOnSkipReasons ?? [],
        ...(dataInvariants ? { dataInvariants } : {})
      });

      onEvent?.({
        type: 'inspection:complete',
        inspectionId,
        report
      });

      return report;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Error inesperado en la ITV.';
      onEvent?.({
        type: 'inspection:error',
        inspectionId,
        message
      });
      throw error;
    }
  }
}
