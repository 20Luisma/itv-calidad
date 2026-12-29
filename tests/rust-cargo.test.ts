import { existsSync } from 'node:fs';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { detectRepoStack } from '../src/application/DetectRepoStack.js';
import type { CommandResult, StationContext } from '../src/domain/types.js';
import { SafeCommandExecutor } from '../src/infrastructure/exec/SafeCommandExecutor.js';
import { StaticTypesStation } from '../src/infrastructure/stations/StaticTypesStation.js';
import { SyntaxConfigStation } from '../src/infrastructure/stations/SyntaxConfigStation.js';
import { TestsCoverageStation } from '../src/infrastructure/stations/TestsCoverageStation.js';

const syntax = new SyntaxConfigStation();
const types = new StaticTypesStation();
const tests = new TestsCoverageStation();
const stations = [syntax, types, tests];
let repoPath: string;

beforeEach(async () => {
  repoPath = await mkdtemp(path.join(tmpdir(), 'itv-rust-'));
  await writeFile(path.join(repoPath, 'Cargo.toml'), '[package]\nname = "demo"\nversion = "0.1.0"\n');
});

afterEach(async () => {
  await rm(repoPath, { recursive: true, force: true });
});

async function mockProject(...responses: Partial<CommandResult>[]) {
  const executor = new SafeCommandExecutor();
  const run = vi.spyOn(executor, 'run').mockImplementation(async (binary, args) => ({
    command: [binary, ...args].join(' '),
    exitCode: 0, stdout: '', stderr: '', durationMs: 1, timedOut: false, notFound: false,
    ...responses.shift()
  }));
  const context: StationContext = {
    repoPath, executor, stack: await detectRepoStack(repoPath),
    commandTimeoutMs: 5000, minCoverage: 75, signal: new AbortController().signal
  };
  return { context, run };
}

describe('Rust / Cargo (#35)', () => {
  it('detecta Cargo.toml y ejecuta las tres estaciones sin escribir en el proyecto', async () => {
    const { context, run } = await mockProject({}, {}, {
      stdout: 'test result: ok. 1 passed; 0 failed;\ntest result: ok. 0 passed; 0 failed;'
    });
    expect(context.stack).toMatchObject({
      primaryStack: 'rust', detectedStacks: ['rust'], hasRustProject: true
    });
    for (const station of stations) expect((await station.run(context)).status).toBe('pass');
    expect(run.mock.calls.map(([, args]) => args)).toEqual([
      ['metadata', '--no-deps', '--format-version', '1', '--offline', '--locked'],
      ['clippy', '--all-targets', '--offline', '--locked', '--', '-D', 'warnings'],
      ['test', '--offline', '--locked']
    ]);
    for (const [binary, , options] of run.mock.calls) {
      expect(binary).toBe('cargo');
      expect(options).toMatchObject({ cwd: repoPath, timeoutMs: 5000 });
      expect(options.signal).toBe(context.signal);
      const target = options.env?.CARGO_TARGET_DIR;
      expect.assert(target);
      expect(options.env?.CARGO_BUILD_BUILD_DIR).toBe(target);
      expect(path.dirname(target)).toBe(path.normalize(tmpdir()));
      expect(existsSync(target)).toBe(false);
    }
    expect(await readdir(repoPath)).toEqual(['Cargo.toml']);
  });

  it('mantiene la prioridad de Node y su suite en repositorios mixtos', async () => {
    await writeFile(path.join(repoPath, 'package.json'), '{"scripts":{"test":"vitest run"}}');
    const { context, run } = await mockProject();
    expect(context.stack.primaryStack).toBe('node');
    expect(context.stack.detectedStacks).toEqual(['node', 'rust']);
    expect((await syntax.run(context)).command).toContain('cargo metadata');
    expect((await types.run(context)).command).toContain('cargo clippy');
    await tests.run(context);
    expect(run).toHaveBeenLastCalledWith('npm', ['test'], expect.anything());
  });

  it.each(stations)('omite $metadata.id si falta Cargo', async (station) => {
    const { context, run } = await mockProject({ notFound: true, exitCode: null });
    expect(await station.run(context)).toMatchObject({
      status: 'skipped', skipReasonCode: 'TOOL_NOT_FOUND'
    });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('no oculta errores previos del repositorio mixto si falta Cargo', async () => {
    await writeFile(path.join(repoPath, 'package.json'), '{');
    await writeFile(path.join(repoPath, 'tsconfig.json'), '{}');
    const missing = { notFound: true, exitCode: null };
    const { context } = await mockProject(missing, {}, missing);
    expect((await syntax.run(context)).status).toBe('fail');
    expect((await types.run(context)).status).toBe('warn');
  });

  it.each([
    'error: no such command: `clippy`',
    "error: 'cargo-clippy.exe' is not installed for the toolchain 'stable-x86_64-pc-windows-msvc'"
  ])('recurre a cargo check si falta Clippy: %s', async (stderr) => {
    const { context, run } = await mockProject({ exitCode: 101, stderr });
    const result = await types.run(context);
    expect(result.status).toBe('pass');
    expect(result.command).toContain('cargo check');
    expect(run).toHaveBeenNthCalledWith(2, 'cargo', ['check', '--all-targets', '--offline', '--locked'],
      expect.objectContaining({ signal: context.signal, timeoutMs: 5000 }));
  });

  it('propaga el fallo de cargo check cuando falta Clippy', async () => {
    const { context } = await mockProject(
      { exitCode: 1, stderr: "error: 'cargo-clippy' is not installed" },
      { exitCode: 101, stderr: 'error: cannot update Cargo.lock' }
    );
    const result = await types.run(context);
    expect(result.status).toBe('fail');
    expect(result.rawOutput).toContain('cannot update Cargo.lock');
  });

  it.each(stations)('propaga errores reales de $metadata.id sin reintentar', async (station) => {
    const { context, run } = await mockProject({ exitCode: 101, stderr: 'error: invalid input' });
    const result = await station.run(context);
    expect(result.status).toBe('fail');
    expect(result.rawOutput).toContain('error: invalid input');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it.each(stations)('no da verde ante un timeout en $metadata.id', async (station) => {
    const { context, run } = await mockProject({ timedOut: true, stderr: 'error: no such command: `clippy`' });
    expect((await station.run(context)).status).toBe('fail');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('respeta la cancelación antes de lanzar cargo check', async () => {
    const controller = new AbortController();
    const { context, run } = await mockProject({
      exitCode: 1, stderr: 'error: no such command: `clippy`'
    });
    controller.abort();
    const result = await types.run({ ...context, signal: controller.signal });
    expect(result.status).toBe('fail');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('limpia el directorio temporal incluso si el ejecutor lanza una excepción', async () => {
    const { context, run } = await mockProject();
    let target = '';
    run.mockImplementationOnce(async (_binary, _args, options) => {
      target = options.env?.CARGO_TARGET_DIR ?? '';
      expect(target).toBeTruthy();
      await writeFile(path.join(target, 'artifact'), 'test');
      throw new Error('aborted');
    });
    await expect(tests.run(context)).rejects.toThrow('aborted');
    expect(existsSync(target)).toBe(false);
  });

  it('avisa cuando cargo test no ejecuta ninguna prueba', async () => {
    const { context } = await mockProject({ stdout: 'test result: ok. 0 passed; 0 failed; 1 ignored;' });
    expect((await tests.run(context)).status).toBe('warn');
  });
});
