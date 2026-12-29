import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { STATION_CATALOG } from '../../domain/catalog.js';
import { createStationResult } from '../../domain/report.js';
import type { Finding, StationContext, StationResult, StationRunner } from '../../domain/types.js';
import { walkRepoFiles } from '../fs/RepoFileWalker.js';
import { missingCargoResult, runCargo } from './cargo.js';

export class SyntaxConfigStation implements StationRunner {
  readonly metadata = STATION_CATALOG['syntax-config'];

  async run(context: StationContext): Promise<StationResult> {
    const startedAt = Date.now();
    const findings: Finding[] = [];
    const outputs: string[] = [];
    const commands: string[] = [];
    let hardFailed = false;

    const { stack, repoPath, executor, commandTimeoutMs, signal } = context;

    // 1. Validar manifiestos JSON del proyecto (siempre sin herramientas externas)
    if (stack.hasPackageJson) {
      commands.push('JSON.parse(package.json)');
      try {
        const raw = await readFile(path.join(repoPath, 'package.json'), 'utf8');
        JSON.parse(raw);
        outputs.push('package.json: JSON válido.');
      } catch (error) {
        hardFailed = true;
        const msg = error instanceof Error ? error.message : 'JSON inválido';
        outputs.push(`package.json inválido: ${msg}`);
        findings.push({
          severity: 'error',
          title: 'package.json con sintaxis JSON inválida',
          file: 'package.json',
          reason: msg,
          howToFix: 'Corregí las comas, llaves o comillas mal cerradas en `package.json`.'
        });
      }
    }

    if (stack.hasComposerJson) {
      const composerRes = await executor.run(
        'composer',
        ['validate', '--strict', '--no-check-publish'],
        { cwd: repoPath, timeoutMs: commandTimeoutMs, ...(signal ? { signal } : {}) }
      );
      commands.push(composerRes.command);
      if (composerRes.notFound) {
        outputs.push('composer no encontrado en PATH.');
        findings.push({
          severity: 'warning',
          title: 'Binario composer no instalado localmente',
          reason: 'El repo es PHP pero `composer` no está disponible en PATH.',
          howToFix: 'Instalá Composer localmente (`brew install composer`) para validar `composer.json`.'
        });
      } else {
        outputs.push(composerRes.stdout || composerRes.stderr || 'composer validate OK');
        if (composerRes.exitCode !== 0) {
          hardFailed = true;
          findings.push({
            severity: 'error',
            title: 'composer.json no pasa validación estricta',
            file: 'composer.json',
            reason: composerRes.stderr || composerRes.stdout || 'Error en composer validate',
            howToFix: 'Ejecutá `composer validate --strict` y corregí los errores reportados.'
          });
        }
      }

      // php -l sobre archivos PHP (funciona con o sin composer.json)
    }

    if (stack.hasComposerJson || stack.detectedStacks.includes('php')) {
      const phpFiles = await walkRepoFiles(repoPath, new Set(['.php']), 60);
      if (phpFiles.length > 0) {
        commands.push(`php -l (${phpFiles.length} archivos)`);
        let phpErrorCount = 0;
        for (const file of phpFiles) {
          const phpRes = await executor.run('php', ['-l', file.absolutePath], {
            cwd: repoPath,
            timeoutMs: 15_000,
            ...(signal ? { signal } : {})
          });
          if (phpRes.notFound) {
            findings.push({
              severity: 'warning',
              title: 'Binario php no instalado localmente',
              reason: 'No se pudo correr `php -l` porque `php` no está en PATH.',
              howToFix: 'Instalá PHP (`brew install php`) para auditar sintaxis PHP.'
            });
            break;
          }
          if (phpRes.exitCode !== 0) {
            hardFailed = true;
            phpErrorCount += 1;
            outputs.push(phpRes.stderr || phpRes.stdout);
            findings.push({
              severity: 'error',
              title: 'Error de sintaxis PHP',
              file: file.relativePath,
              reason: phpRes.stderr || phpRes.stdout || 'Syntax error',
              howToFix: `Ejecutá \`php -l ${file.relativePath}\` y corregí el error de parseo.`
            });
          }
        }
        if (phpErrorCount === 0) {
          outputs.push(`php -l: ${phpFiles.length} archivo(s) PHP válidos.`);
        }
      }
    }

    // 2. Node / JS: si existe script lint en package.json lo ejecuta, si no valida archivos .js/.mjs con node --check
    if (stack.hasPackageJson || stack.detectedStacks.includes('node')) {
      if (stack.packageScripts.lint) {
        const lintRes = await executor.run('npm', ['run', 'lint'], {
          cwd: repoPath,
          timeoutMs: commandTimeoutMs,
          ...(signal ? { signal } : {})
        });
        commands.push(lintRes.command);
        outputs.push(lintRes.stdout || lintRes.stderr || 'npm run lint OK');
        if (lintRes.exitCode !== 0) {
          hardFailed = true;
          findings.push({
            severity: 'error',
            title: 'Falló el linter del proyecto (npm run lint)',
            reason: (lintRes.stderr || lintRes.stdout).slice(0, 400),
            howToFix: 'Ejecutá `npm run lint` en local y corregí las reglas marcadas.'
          });
        }
      } else {
        const jsFiles = await walkRepoFiles(repoPath, new Set(['.js', '.mjs', '.cjs']), 40);
        if (jsFiles.length > 0) {
          commands.push(`node --check (${jsFiles.length} archivos JS)`);
          for (const file of jsFiles) {
            const checkRes = await executor.run(process.execPath, ['--check', file.absolutePath], {
              cwd: repoPath,
              timeoutMs: 10_000,
              ...(signal ? { signal } : {})
            });
            if (checkRes.exitCode !== 0) {
              hardFailed = true;
              outputs.push(checkRes.stderr || checkRes.stdout);
              findings.push({
                severity: 'error',
                title: 'Error de sintaxis JavaScript',
                file: file.relativePath,
                reason: checkRes.stderr || 'Error de parseo JS',
                howToFix: `Corregí la sintaxis en \`${file.relativePath}\` y verificá con \`node --check\`.`
              });
            }
          }
          if (!hardFailed) {
            outputs.push(`node --check: ${jsFiles.length} archivo(s) JS válidos.`);
          }
        }
      }
    }

    // 3. Python: py_compile (con o sin pyproject.toml / requirements.txt)
    if (stack.hasPythonProject || stack.detectedStacks.includes('python')) {
      const pyFiles = await walkRepoFiles(repoPath, new Set(['.py']), 50);
      if (pyFiles.length > 0) {
        const pyRes = await executor.run(
          'python3',
          ['-m', 'py_compile', ...pyFiles.map((f) => f.absolutePath)],
          { cwd: repoPath, timeoutMs: commandTimeoutMs, ...(signal ? { signal } : {}) }
        );
        commands.push(`python3 -m py_compile (${pyFiles.length} archivos)`);
        if (pyRes.notFound) {
          findings.push({
            severity: 'warning',
            title: 'python3 no encontrado en PATH',
            reason: 'No se pudo verificar sintaxis Python.',
            howToFix: 'Instalá Python 3 para habilitar la verificación de sintaxis.'
          });
        } else if (pyRes.exitCode !== 0) {
          hardFailed = true;
          outputs.push(pyRes.stderr || pyRes.stdout);
          findings.push({
            severity: 'error',
            title: 'Error de sintaxis Python',
            reason: pyRes.stderr || pyRes.stdout,
            howToFix: 'Corregí el error de sintaxis indicado por `py_compile`.'
          });
        } else {
          outputs.push(`py_compile: ${pyFiles.length} archivo(s) Python válidos.`);
        }
      }
    }

    // 4. .NET / C#: validación de proyectos .csproj y compilación de sintaxis
    if (stack.hasDotnetProject || stack.detectedStacks.includes('dotnet')) {
      const csprojFiles = await walkRepoFiles(repoPath, new Set(['.csproj']), 20);
      for (const file of csprojFiles) {
        const xml = await readFile(file.absolutePath, 'utf8').catch(() => '');
        if (!/<Project\b/i.test(xml) || !/<\/Project>/i.test(xml)) {
          hardFailed = true;
          findings.push({
            severity: 'error',
            title: 'Archivo .csproj con XML incompleto o inválido',
            file: file.relativePath,
            reason: 'No se encontró una etiqueta raíz <Project>...</Project> válida.',
            howToFix: `Revisa la estructura XML de \`${file.relativePath}\`.`
          });
        }
      }
      if (csprojFiles.length > 0) {
        commands.push(`XML check (${csprojFiles.length} .csproj)`);
        outputs.push(`.csproj revisados: ${csprojFiles.length} archivo(s).`);
      }
    }

    // 5. Go: validación de go.mod
    if (stack.hasGoProject) {
      commands.push('check(go.mod)');
      const raw = await readFile(path.join(repoPath, 'go.mod'), 'utf8').catch(() => '');
      if (!/^module\s+\S+/m.test(raw)) {
        hardFailed = true;
        findings.push({
          severity: 'error',
          title: 'go.mod sin directiva module válida',
          file: 'go.mod',
          reason: 'No se encontró una declaración `module <ruta>` válida en `go.mod`.',
          howToFix: 'Ejecuta `go mod init <modulo>` o corrige la cabecera de `go.mod`.'
        });
      } else {
        outputs.push('go.mod: directiva module válida.');
      }
    }

    // 6. Flutter / Dart: validación de pubspec.yaml
    if (stack.hasFlutterProject) {
      commands.push('check(pubspec.yaml)');
      const raw = await readFile(path.join(repoPath, 'pubspec.yaml'), 'utf8').catch(() => '');
      if (!/^name\s*:\s*[a-z0-9_]+/m.test(raw)) {
        hardFailed = true;
        findings.push({
          severity: 'error',
          title: 'pubspec.yaml sin campo name válido',
          file: 'pubspec.yaml',
          reason: 'No se encontró un campo `name:` válido en `pubspec.yaml`.',
          howToFix: 'Define un `name: mi_app` válido en snake_case al inicio de `pubspec.yaml`.'
        });
      } else {
        outputs.push('pubspec.yaml: manifiesto Flutter/Dart válido.');
      }
    }

    // 7. Rust: Cargo valida el manifiesto y los miembros del workspace.
    if (stack.hasRustProject) {
      const { res } = await runCargo(context, 'metadata');
      if (res.notFound) {
        const missing = missingCargoResult(this.metadata, res, Date.now() - startedAt);
        if (commands.length === 0 && findings.length === 0) return missing;
        findings.push(...missing.findings);
      } else if (res.exitCode !== 0 || res.timedOut) {
        hardFailed = true;
        outputs.push(res.stderr || res.stdout);
        findings.push({
          severity: 'error',
          title: res.timedOut ? 'Timeout validando Cargo.toml' : 'Falló la validación de Cargo.toml',
          file: 'Cargo.toml',
          reason: (res.stderr || res.stdout).slice(0, 500) || 'Falló cargo metadata.',
          howToFix: 'Ejecuta `cargo metadata --no-deps --format-version 1` y revisa los manifiestos indicados.'
        });
      } else {
        outputs.push('Cargo.toml: metadatos válidos.');
      }
      commands.push(res.command);
    }

    const durationMs = Date.now() - startedAt;
    if (commands.length === 0) {
      return createStationResult({
        metadata: this.metadata,
        command: 'Sin manifiestos reconocidos',
        status: 'skipped',
        skipReasonCode: 'NOT_APPLICABLE_STACK',
        durationMs,
        summary: 'No se detectaron archivos PHP, Node/JS, Python, .NET, Go, Flutter/Dart ni Rust para validar sintaxis.',
        rawOutput: 'Stack no reconocido en la raíz del repositorio.',
        findings
      });
    }

    const status = hardFailed ? 'fail' : findings.length > 0 ? 'warn' : 'pass';
    const summary = hardFailed
      ? `Se detectaron ${findings.filter((f) => f.severity === 'error').length} error(es) de sintaxis o configuración.`
      : findings.length > 0
        ? 'Sintaxis revisada con observaciones (faltan binarios locales opcionales).'
        : 'Sintaxis y archivos de configuración 100% válidos.';

    return createStationResult({
      metadata: this.metadata,
      command: commands.join(' && '),
      status,
      durationMs,
      summary,
      rawOutput: outputs.filter(Boolean).join('\n\n') || 'OK',
      findings
    });
  }
}
