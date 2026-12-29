import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createStationResult } from '../../domain/report.js';
import type { CommandResult, StationContext, StationMetadata, StationResult } from '../../domain/types.js';
import { runStationCommand } from './stationHelpers.js';

// --offline por sí solo permite crear o actualizar Cargo.lock.
const readOnly = ['--offline', '--locked'];
const cargoArgs = {
  metadata: ['metadata', '--no-deps', '--format-version', '1', ...readOnly],
  clippy: ['clippy', '--all-targets', ...readOnly, '--', '-D', 'warnings'],
  check: ['check', '--all-targets', ...readOnly],
  test: ['test', ...readOnly]
};

export async function runCargo(context: StationContext, command: keyof typeof cargoArgs) {
  const target = await mkdtemp(path.join(tmpdir(), 'itv-cargo-'));
  try {
    return await runStationCommand(context, 'cargo', cargoArgs[command], {
      CARGO_TARGET_DIR: target,
      CARGO_BUILD_BUILD_DIR: target
    });
  } finally {
    await rm(target, { recursive: true, force: true, maxRetries: 3 });
  }
}

export function isClippyMissing(res: CommandResult): boolean {
  if (res.notFound || res.timedOut || res.exitCode === null || res.exitCode === 0) return false;
  // Cargo sin subcomando y rustup sin el componente instalado, respectivamente.
  return /^error: no such (?:sub)?command: [`'"]clippy[`'"]/i.test(res.stderr) ||
    /^error: [`'"]cargo-clippy(?:\.exe)?[`'"] is not installed\b/i.test(res.stderr);
}

export function missingCargoResult(
  metadata: StationMetadata,
  res: CommandResult,
  durationMs: number
): StationResult {
  return createStationResult({
    metadata,
    command: res.command,
    status: 'skipped',
    skipReasonCode: 'TOOL_NOT_FOUND',
    durationMs,
    summary: 'No se pudo verificar el proyecto Rust porque no se encontró Cargo.',
    rawOutput: res.stderr,
    findings: [
      {
        severity: 'warning',
        title: 'Cargo no disponible',
        reason: 'Se detectó Cargo.toml pero el ejecutable cargo no está en PATH.',
        howToFix: 'Instala Rust con Cargo y comprueba que `cargo --version` funciona.'
      }
    ]
  });
}
