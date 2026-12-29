import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { STATION_CATALOG } from '../../domain/catalog.js';
import { createStationResult } from '../../domain/report.js';
import type { Finding, StationContext, StationResult, StationRunner } from '../../domain/types.js';
import { createMissingBinaryResult, runStationCommand } from './stationHelpers.js';
import { missingCargoResult, runCargo } from './cargo.js';

async function exists(target: string): Promise<boolean> {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

export function extractCoveragePercent(output: string): number | null {
  // Formato Vitest/Istanbul: "All files |   88.50 |"
  const allFilesMatch = /All files\s*\|\s*(\d+(?:\.\d+)?)/i.exec(output);
  if (allFilesMatch?.[1]) {
    return Number(allFilesMatch[1]);
  }
  // Formato Pytest-cov: "TOTAL   120   12   90%"
  const pytestMatch = /^TOTAL\s+\d+\s+\d+\s+(?:\d+\s+\d+\s+)?(\d+(?:\.\d+)?)%/m.exec(output);
  if (pytestMatch?.[1]) {
    return Number(pytestMatch[1]);
  }
  // Formato PHPUnit: "Lines:   82.50%"
  const phpunitMatch = /Lines:\s*(\d+(?:\.\d+)?)%/i.exec(output);
  if (phpunitMatch?.[1]) {
    return Number(phpunitMatch[1]);
  }
  // Formato Coverlet (.NET): "| Total | 84.2% |"
  const coverletMatch = /\|\s*Total\s*\|\s*(\d+(?:\.\d+)?)%/i.exec(output);
  if (coverletMatch?.[1]) {
    return Number(coverletMatch[1]);
  }
  // Formato Go test: "coverage: 84.5% of statements"
  const goMatch = /coverage:\s*(\d+(?:\.\d+)?)%\s+of\s+statements/i.exec(output);
  if (goMatch?.[1]) {
    return Number(goMatch[1]);
  }
  return null;
}

export class TestsCoverageStation implements StationRunner {
  readonly metadata = STATION_CATALOG['tests-coverage'];

  async run(context: StationContext): Promise<StationResult> {
    const startedAt = Date.now();
    const { stack, repoPath, executor, commandTimeoutMs, minCoverage, signal } = context;
    const findings: Finding[] = [];

    let binary = '';
    let args: string[] = [];

    // Selección de suite según stack
    if (stack.primaryStack === 'php' || (stack.hasComposerJson && !stack.packageScripts.test)) {
      const localPhpunit = path.join(repoPath, 'vendor', 'bin', 'phpunit');
      if (await exists(localPhpunit)) {
        binary = localPhpunit;
        args = [];
      } else if (stack.composerScripts.test) {
        binary = 'composer';
        args = ['test'];
      }
    }

    if (!binary && stack.hasPackageJson) {
      if (stack.packageScripts['test:coverage']) {
        binary = 'npm';
        args = ['run', 'test:coverage'];
      } else if (
        stack.packageScripts.test &&
        !stack.packageScripts.test.includes('no test specified')
      ) {
        binary = 'npm';
        args = ['test'];
      }
    }

    if (!binary && stack.hasPythonProject) {
      binary = 'pytest';
      args = ['-q'];
    }

    if (!binary && stack.hasDotnetProject) {
      binary = 'dotnet';
      args = ['test', '--nologo'];
    }

    if (!binary && stack.hasGoProject) {
      binary = 'go';
      args = ['test', '-cover', './...'];
    }

    if (!binary && stack.hasFlutterProject) {
      const pubspec = await readFile(path.join(repoPath, 'pubspec.yaml'), 'utf8').catch(() => '');
      const usesFlutterSdk = /\bsdk:\s*flutter\b/i.test(pubspec);
      binary = usesFlutterSdk ? 'flutter' : 'dart';
      args = ['test'];
    }

    if (!binary && stack.hasRustProject) {
      binary = 'cargo';
    }

    if (!binary) {
      return createStationResult({
        metadata: this.metadata,
        command: 'Sin suite de tests configurada',
        status: 'warn',
        durationMs: Date.now() - startedAt,
        summary: 'No se encontró ninguna suite de tests ejecutable en el repositorio.',
        rawOutput: 'No hay script `test` en package.json, ni `vendor/bin/phpunit`, ni proyecto Python con pytest.',
        findings: [
          {
            severity: 'warning',
            title: 'Repositorio sin suite de tests automáticos',
            reason: 'Sin tests locales no podés detectar regresiones antes de subir cambios.',
            howToFix: 'Configurá Vitest/Jest (Node), PHPUnit (PHP) o Pytest (Python) y un script `test`.'
          }
        ]
      });
    }

    const { res, combinedOutput } = binary === 'cargo'
      ? await runCargo(context, 'test')
      : await runStationCommand(context, binary, args);
    const durationMs = Date.now() - startedAt;

    if (res.notFound) {
      if (binary === 'cargo') return missingCargoResult(this.metadata, res, durationMs);
      return createMissingBinaryResult({
        metadata: this.metadata,
        command: res.command,
        durationMs,
        summary: `No se encontró el ejecutable \`${binary}\` en el entorno local.`,
        rawOutput: combinedOutput,
        findingTitle: `Ejecutable ${binary} no disponible`,
        findingReason: res.stderr,
        howToFix: `Instalá \`${binary}\` o las dependencias del proyecto antes de correr la ITV.`
      });
    }

    if (res.exitCode !== 0 || res.timedOut) {
      const isEnvMismatch =
        binary !== 'cargo' &&
        !res.timedOut &&
        /EROFS|read-only file system|ERR_DLOPEN_FAILED|Cannot find module ['"][^'"]*(?:binding|darwin|win32|linux-x64|linux-arm64|wasi)/i.test(
          combinedOutput
        );

      if (isEnvMismatch) {
        findings.push({
          severity: 'warning',
          title: 'Entorno incompatible para ejecutar tests (binarios nativos de otro SO o volumen :ro)',
          reason:
            'Se detectó un fallo de entorno (binarios nativos de macOS/Windows dentro de Docker Linux o volumen montado en solo lectura `:ro`), no un fallo funcional de tus tests.',
          howToFix:
            'Ejecuta `npx -y itv-calidad . --fast` directamente en tu máquina host para correr la suite de tests con tus binarios nativos.'
        });

        return createStationResult({
          metadata: this.metadata,
          command: res.command,
          status: 'warn',
          durationMs,
          summary:
            'Tests omitidos por incompatibilidad de entorno (binarios nativos de otro SO o volumen :ro).',
          rawOutput: combinedOutput,
          findings
        });
      }

      findings.push({
        severity: 'error',
        title: res.timedOut ? 'Timeout ejecutando tests' : 'Fallaron uno o más tests automáticos',
        reason: combinedOutput.slice(-600) || `Código de salida ${String(res.exitCode)}`,
        howToFix: `Ejecuta \`${res.command}\` en local, reproduce el fallo y corrige el código o contrato roto.`
      });

      return createStationResult({
        metadata: this.metadata,
        command: res.command,
        status: 'fail',
        durationMs,
        summary: 'La suite de tests falló. Push bloqueado hasta poner los tests en verde.',
        rawOutput: combinedOutput,
        findings
      });
    }

    // Cargo también devuelve 0 si ninguna suite (incluidos los doctests) ejecutó pruebas.
    if (
      binary === 'cargo' &&
      /^test result: ok\. 0 passed;/m.test(res.stdout) &&
      !/^test result: ok\. [1-9]\d* passed;/m.test(res.stdout)
    ) {
      return createStationResult({
        metadata: this.metadata,
        command: res.command,
        status: 'warn',
        durationMs,
        summary: 'Cargo terminó sin ejecutar ninguna prueba.',
        rawOutput: combinedOutput,
        findings: [
          {
            severity: 'warning',
            title: 'No se ejecutaron pruebas de Rust',
            reason: 'Todas las suites informaron cero pruebas superadas.',
            howToFix: 'Agrega pruebas con #[test] o comprueba si están marcadas con #[ignore].'
          }
        ]
      });
    }

    const coveragePercent = extractCoveragePercent(combinedOutput);
    const metrics: Record<string, number | string> = {
      minCoverageGate: `${minCoverage}%`
    };

    if (coveragePercent !== null) {
      metrics.coverage = `${coveragePercent}%`;
      if (coveragePercent < minCoverage) {
        findings.push({
          severity: 'error',
          title: `Cobertura insuficiente (${coveragePercent}% < ${minCoverage}%)`,
          reason: `La cobertura medida (${coveragePercent}%) está por debajo del umbral exigido (${minCoverage}%).`,
          howToFix: 'Agregá tests unitarios para las ramas y casos borde sin cubrir.'
        });
        return createStationResult({
          metadata: this.metadata,
          command: res.command,
          status: 'fail',
          durationMs,
          summary: `Tests en verde pero cobertura (${coveragePercent}%) debajo del mínimo (${minCoverage}%).`,
          rawOutput: combinedOutput,
          findings,
          metrics
        });
      }
    }

    return createStationResult({
      metadata: this.metadata,
      command: res.command,
      status: 'pass',
      durationMs,
      summary:
        coveragePercent !== null
          ? `Tests en verde con ${coveragePercent}% de cobertura (umbral ${minCoverage}%).`
          : 'Suite de tests ejecutada con éxito (100% en verde).',
      rawOutput: combinedOutput || 'Tests OK',
      findings,
      metrics
    });
  }
}
