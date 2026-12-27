import {
  DATA_INVARIANTS_SCHEMA_VERSION,
  type CustomCommandAuditResult,
  type DataInvariantRuleResult,
  type DataInvariantsConfig,
  type DataInvariantsReport
} from '../domain/dataInvariants.js';
import { evaluateInvariantRule } from '../domain/dataInvariantRules.js';
import type { SupportedLang } from '../domain/i18n.js';
import type { CommandExecutor, Finding, RepoStack } from '../domain/types.js';
import {
  loadDataInvariantsConfig,
  loadDatasets
} from '../infrastructure/config/loadDataInvariantsConfig.js';
import { SafeCommandExecutor } from '../infrastructure/exec/SafeCommandExecutor.js';
import {
  resolveRepoScriptCommand,
  runCustomInvariantsCommand
} from './CustomInvariantsRunner.js';
import { detectRepoStack } from './DetectRepoStack.js';

export { parseSafeCustomCommand } from './CustomInvariantsRunner.js';

export interface RunDataInvariantsOptions {
  readonly repoPath: string;
  readonly configFile?: string;
  readonly lang?: SupportedLang;
  readonly stack?: RepoStack;
  readonly executor?: CommandExecutor;
  readonly commandTimeoutMs?: number;
  readonly signal?: AbortSignal;
}

function buildFindings(
  ruleResults: readonly DataInvariantRuleResult[],
  config: DataInvariantsConfig | null,
  configFile: string | undefined,
  customResult: CustomCommandAuditResult | undefined,
  lang: SupportedLang
): Finding[] {
  const findings: Finding[] = [];
  for (const r of ruleResults) {
    if (r.status === 'pass') continue;
    const sampleText = r.samples.map((s) => `#${s.recordIndex}: ${s.detail}`).join(' | ');
    const targetFile = config?.datasets[r.dataset]?.path ?? configFile;
    findings.push({
      severity: r.status === 'fail' ? 'error' : 'warning',
      title: `[Invariants] ${r.id} (${r.type})`,
      ...(targetFile ? { file: targetFile } : {}),
      reason: sampleText ? `${r.message} ${sampleText}` : r.message,
      howToFix:
        lang === 'en'
          ? `Fix dataset "${r.dataset}" records or adjust rule "${r.id}" severity in ${configFile ?? 'itv.invariants.json'}.`
          : `Corregir los registros del dataset "${r.dataset}" o ajustar la severidad de la regla "${r.id}" en ${configFile ?? 'itv.invariants.json'}.`
    });
  }
  if (customResult && customResult.status !== 'pass') {
    findings.push({
      severity: customResult.status === 'fail' ? 'error' : 'warning',
      title: '[Invariants] customCommand',
      ...(configFile ? { file: configFile } : {}),
      reason: customResult.summary,
      howToFix:
        lang === 'en'
          ? `Run "${customResult.command}" locally and fix the failing invariant checks.`
          : `Ejecutar "${customResult.command}" en local y corregir las invariantes que fallan.`
    });
  }
  return findings;
}

function countByStatus(
  ruleResults: readonly DataInvariantRuleResult[],
  customCommand: CustomCommandAuditResult | undefined,
  status: 'pass' | 'warn' | 'fail'
): number {
  const fromRules = ruleResults.filter((r) => r.status === status).length;
  return customCommand?.status === status ? fromRules + 1 : fromRules;
}

export async function runDataInvariantsAudit(
  options: RunDataInvariantsOptions
): Promise<DataInvariantsReport> {
  const startedAt = Date.now();
  const lang: SupportedLang = options.lang ?? 'es';
  const stack = options.stack ?? (await detectRepoStack(options.repoPath));
  const loaded = await loadDataInvariantsConfig(stack.repoPath, options.configFile);
  const customSpec = resolveRepoScriptCommand(stack, loaded?.config ?? null);

  if (!loaded && !customSpec) {
    throw new Error(
      lang === 'en'
        ? 'No itv.invariants.json or test:invariants script found in the repository.'
        : 'No se encontró itv.invariants.json ni un script test:invariants en el repositorio.'
    );
  }

  let datasetsLoaded = 0;
  let totalRecords = 0;
  const ruleResults: DataInvariantRuleResult[] = [];
  if (loaded) {
    const loadedData = await loadDatasets(stack.repoPath, loaded.config);
    datasetsLoaded = Object.keys(loadedData.datasets).length;
    totalRecords = loadedData.totalRecords;
    for (const rule of loaded.config.rules) {
      ruleResults.push(evaluateInvariantRule(rule, loadedData.datasets, lang));
    }
  }

  const executor = options.executor ?? new SafeCommandExecutor();
  const customCommand = customSpec
    ? await runCustomInvariantsCommand(
        customSpec,
        stack.repoPath,
        executor,
        options.commandTimeoutMs ?? 60_000,
        lang,
        options.signal
      )
    : undefined;

  const passed = countByStatus(ruleResults, customCommand, 'pass');
  const warnings = countByStatus(ruleResults, customCommand, 'warn');
  const errors = countByStatus(ruleResults, customCommand, 'fail');
  const status: DataInvariantsReport['status'] =
    errors > 0 ? 'fail' : warnings > 0 ? 'warn' : 'pass';

  return {
    schemaVersion: DATA_INVARIANTS_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    lang,
    readOnly: true,
    ...(loaded ? { configFile: loaded.configFile } : {}),
    status,
    blocksPush: status === 'fail',
    durationMs: Date.now() - startedAt,
    summary: {
      datasetsLoaded,
      totalRecords,
      totalRules: ruleResults.length + (customCommand ? 1 : 0),
      passed,
      warnings,
      errors
    },
    rules: ruleResults,
    ...(customCommand ? { customCommand } : {}),
    findings: buildFindings(ruleResults, loaded?.config ?? null, loaded?.configFile, customCommand, lang)
  };
}
