import { access } from 'node:fs/promises';
import path from 'node:path';
import { STATION_CATALOG } from '../../domain/catalog.js';
import { createStationResult } from '../../domain/report.js';
import { finalizeStationFindings } from '../../domain/ruleExceptions.js';
import type { Finding, StationContext, StationResult, StationRunner } from '../../domain/types.js';
import { scanEuCompliance } from '../scanners/EuComplianceScanner.js';
import { scanHttpSecurity } from '../scanners/HttpSecurityScanner.js';
import { scanInfraRuntime } from '../scanners/InfraRuntimeScanner.js';
import { scanLegalPiiAndAttribution } from '../scanners/LegalPiiScanner.js';
import { scanLegalFilesAndLicenses } from '../scanners/LicenseCompatibilityScanner.js';
import { scanSecretsAndIps } from '../scanners/SecretAndIpScanner.js';
import { buildSecurityChecklist } from '../scanners/SecurityChecklistScanner.js';
import { scanTrackedPublicIpsAndHygiene } from '../scanners/TrackedPublicIpScanner.js';

export class SecurityCvesStation implements StationRunner {
  readonly metadata = STATION_CATALOG['security-cves'];

  async run(context: StationContext): Promise<StationResult> {
    const startedAt = Date.now();
    const { stack, repoPath, executor, commandTimeoutMs, signal } = context;
    const findings: Finding[] = [];
    const outputs: string[] = [];
    const commands: string[] = [];

    let dependencyAuditStatus: 'pass' | 'fail' | 'skipped' = 'skipped';
    let dependencyAuditDetail = 'Sin gestor de dependencias auditable detectado.';
    let hardFailed = false;

    // 1. Auditoría de dependencias (CVEs)
    if (stack.hasPackageJson) {
      const res = await executor.run('npm', ['audit', '--audit-level=moderate'], {
        cwd: repoPath,
        timeoutMs: commandTimeoutMs,
        ...(signal ? { signal } : {})
      });
      commands.push(res.command);
      const out = [res.stdout, res.stderr].filter(Boolean).join('\n');
      outputs.push(out || 'npm audit: 0 vulnerabilidades');

      if (res.notFound) {
        dependencyAuditStatus = 'skipped';
        dependencyAuditDetail = 'npm no encontrado en PATH.';
      } else if (res.exitCode === 0) {
        dependencyAuditStatus = 'pass';
        dependencyAuditDetail = 'npm audit: 0 vulnerabilidades moderadas/altas/críticas.';
      } else if (/ENOLOCK|audit endpoint returned an error|ENOTFOUND|EAI_AGAIN/i.test(out)) {
        dependencyAuditStatus = 'skipped';
        dependencyAuditDetail = 'No se pudo completar npm audit (falta package-lock.json o sin acceso a red).';
        findings.push({
          severity: 'warning',
          title: 'npm audit no pudo completarse',
          reason: out.slice(0, 350),
          howToFix: 'Asegúrate de tener `package-lock.json` generado y conexión para validar CVEs.'
        });
      } else {
        hardFailed = true;
        dependencyAuditStatus = 'fail';
        dependencyAuditDetail = 'npm audit reportó vulnerabilidades conocidas (CVEs).';
        findings.push({
          severity: 'error',
          title: 'Vulnerabilidades (CVEs) detectadas por npm audit',
          reason: out.slice(0, 500),
          howToFix: 'Ejecuta `npm audit` y actualiza las dependencias afectadas (`npm audit fix` o actualización de versión).'
        });
      }
    }

    if (stack.hasComposerJson) {
      const res = await executor.run('composer', ['audit', '--no-interaction'], {
        cwd: repoPath,
        timeoutMs: commandTimeoutMs,
        ...(signal ? { signal } : {})
      });
      commands.push(res.command);
      const out = [res.stdout, res.stderr].filter(Boolean).join('\n');
      outputs.push(out || 'composer audit: 0 vulnerabilidades');

      if (res.notFound) {
        findings.push({
          severity: 'warning',
          title: 'composer no encontrado para auditar CVEs PHP',
          reason: res.stderr,
          howToFix: 'Instala Composer para ejecutar `composer audit`.'
        });
      } else if (res.exitCode === 0) {
        if (dependencyAuditStatus !== 'fail') {
          dependencyAuditStatus = 'pass';
          dependencyAuditDetail = 'composer audit: 0 vulnerabilidades conocidas.';
        }
      } else {
        hardFailed = true;
        dependencyAuditStatus = 'fail';
        dependencyAuditDetail = 'composer audit reportó vulnerabilidades conocidas.';
        findings.push({
          severity: 'error',
          title: 'Vulnerabilidades (CVEs) detectadas por composer audit',
          reason: out.slice(0, 500),
          howToFix: 'Actualiza los paquetes vulnerables con `composer update` y vuelve a ejecutar `composer audit`.'
        });
      }
    }

    if (stack.hasPythonProject) {
      const res = await executor.run('pip-audit', [], {
        cwd: repoPath,
        timeoutMs: commandTimeoutMs,
        ...(signal ? { signal } : {})
      });
      if (!res.notFound) {
        commands.push('pip-audit');
        const out = [res.stdout, res.stderr].filter(Boolean).join('\n');
        outputs.push(out || 'pip-audit OK');
        if (res.exitCode === 0) {
          if (dependencyAuditStatus !== 'fail') {
            dependencyAuditStatus = 'pass';
            dependencyAuditDetail = 'pip-audit: 0 vulnerabilidades conocidas.';
          }
        } else {
          hardFailed = true;
          dependencyAuditStatus = 'fail';
          dependencyAuditDetail = 'pip-audit detectó dependencias Python vulnerables.';
          findings.push({
            severity: 'error',
            title: 'Vulnerabilidades detectadas por pip-audit',
            reason: out.slice(0, 500),
            howToFix: 'Actualiza los paquetes vulnerables en `requirements.txt` o `pyproject.toml`.'
          });
        }
      }
    }

    if (stack.hasDotnetProject) {
      const res = await executor.run(
        'dotnet',
        ['list', 'package', '--vulnerable', '--include-transitive'],
        { cwd: repoPath, timeoutMs: commandTimeoutMs, ...(signal ? { signal } : {}) }
      );
      if (res.notFound) {
        findings.push({
          severity: 'warning',
          title: 'SDK de .NET no encontrado para auditar CVEs NuGet',
          reason: res.stderr || 'dotnet no está disponible en PATH.',
          howToFix: 'Instala el SDK de .NET para ejecutar `dotnet list package --vulnerable`.'
        });
      } else {
        commands.push('dotnet list package --vulnerable --include-transitive');
        const out = [res.stdout, res.stderr].filter(Boolean).join('\n');
        outputs.push(out || 'dotnet list package --vulnerable OK');
        const hasVulnerablePkgs = /has the following vulnerable packages/i.test(out);
        if (res.exitCode === 0 && !hasVulnerablePkgs) {
          if (dependencyAuditStatus !== 'fail') {
            dependencyAuditStatus = 'pass';
            dependencyAuditDetail = 'NuGet audit: 0 vulnerabilidades conocidas.';
          }
        } else {
          hardFailed = true;
          dependencyAuditStatus = 'fail';
          dependencyAuditDetail = 'dotnet list package --vulnerable reportó paquetes NuGet vulnerables.';
          findings.push({
            severity: 'error',
            title: 'Vulnerabilidades (CVEs) detectadas en paquetes NuGet (.NET)',
            reason: out.slice(0, 500),
            howToFix: 'Actualiza las referencias vulnerables en tu `.csproj` con `dotnet add package <paquete>`.'
          });
        }
      }
    }

    if (stack.hasGoProject) {
      const res = await executor.run('govulncheck', ['./...'], {
        cwd: repoPath,
        timeoutMs: commandTimeoutMs,
        ...(signal ? { signal } : {})
      });
      if (res.notFound) {
        findings.push({
          severity: 'warning',
          title: 'govulncheck no encontrado para auditar CVEs en Go',
          reason: res.stderr || 'govulncheck no está instalado en PATH.',
          howToFix: 'Instala `govulncheck` con `go install golang.org/x/vuln/cmd/govulncheck@latest`.'
        });
      } else {
        commands.push('govulncheck ./...');
        const out = [res.stdout, res.stderr].filter(Boolean).join('\n');
        outputs.push(out || 'govulncheck OK');
        if (res.exitCode === 0) {
          if (dependencyAuditStatus !== 'fail') {
            dependencyAuditStatus = 'pass';
            dependencyAuditDetail = 'govulncheck: 0 vulnerabilidades conocidas en Go.';
          }
        } else {
          hardFailed = true;
          dependencyAuditStatus = 'fail';
          dependencyAuditDetail = 'govulncheck detectó vulnerabilidades en dependencias Go.';
          findings.push({
            severity: 'error',
            title: 'Vulnerabilidades (CVEs) detectadas por govulncheck (Go)',
            reason: out.slice(0, 500),
            howToFix: 'Actualiza los módulos vulnerables con `go get -u` y `go mod tidy`.'
          });
        }
      }
    }

    if (stack.hasFlutterProject) {
      let hasPubspecLock = false;
      try {
        await access(path.join(repoPath, 'pubspec.lock'));
        hasPubspecLock = true;
      } catch {
        hasPubspecLock = false;
      }

      if (hasPubspecLock) {
        commands.push('pub (pubspec.yaml + pubspec.lock)');
        outputs.push('Gestor pub detectado con pubspec.lock versionado.');
        if (dependencyAuditStatus !== 'fail') {
          dependencyAuditStatus = 'pass';
          dependencyAuditDetail = 'Gestor pub detectado (pubspec.yaml + pubspec.lock).';
        }
      } else {
        commands.push('pub (pubspec.yaml sin pubspec.lock)');
        outputs.push('Gestor pub detectado, pero falta pubspec.lock versionado.');
        if (dependencyAuditStatus === 'skipped') {
          dependencyAuditDetail = 'Gestor pub detectado (pubspec.yaml), pero falta pubspec.lock versionado.';
        }
        findings.push({
          severity: 'warning',
          title: 'Falta pubspec.lock en proyecto Flutter/Dart',
          reason:
            'Sin `pubspec.lock` versionado las compilaciones no son reproducibles y dificulta auditar versiones exactas de dependencias.',
          howToFix: 'Ejecuta `flutter pub get` (o `dart pub get`) y versiona `pubspec.lock` en Git.'
        });
      }
    }

    // 2. Escáneres locales de secretos, IPv4 públicas rastreadas, higiene HTTP e infra (#44, #45)
    const [secretScan, trackedIpScan, httpSecScan, infraScan] = await Promise.all([
      scanSecretsAndIps(repoPath),
      scanTrackedPublicIpsAndHygiene(repoPath, executor),
      scanHttpSecurity(repoPath),
      scanInfraRuntime(repoPath, stack)
    ]);
    commands.push(
      `escáner local de secretos e IPs (${secretScan.filesScanned} archivos)`,
      `IPv4 públicas/higiene git (${trackedIpScan.filesScanned} archivos) + HTTP/infra (${httpSecScan.filesScanned + infraScan.filesScanned} archivos)`
    );
    findings.push(
      ...secretScan.findings,
      ...trackedIpScan.findings,
      ...httpSecScan.findings,
      ...infraScan.findings
    );

    // 3. Checklist de Tranquilidad / Diligencia Debida en Seguridad (OWASP ASVS + RGPD Art. 32)
    const { checklist, extraFindings } = await buildSecurityChecklist({
      repoPath,
      stack,
      secretFindings: secretScan.findings,
      dependencyAuditStatus,
      dependencyAuditDetail
    });
    findings.push(...extraFindings);

    outputs.push(
      `Checklist de Tranquilidad en Seguridad: ${checklist.automatedPassed}/${checklist.automatedTotal} controles automáticos en verde (${checklist.scorePercent}%).`
    );

    // 4. Controles locales de cumplimiento legal, licencias, PII y atribución (#36)
    if (context.legalChecks?.enabled !== false) {
      const legalFailMode = context.legalChecks?.failOnFindings === true;
      const legalSeverity: 'warning' | 'error' = legalFailMode ? 'error' : 'warning';
      const [licenseScan, piiScan] = await Promise.all([
        scanLegalFilesAndLicenses(repoPath, {
          severity: legalSeverity,
          ...(context.legalChecks?.requireLegalFiles !== undefined
            ? { requireLegalFiles: context.legalChecks.requireLegalFiles }
            : {})
        }),
        scanLegalPiiAndAttribution(repoPath, { severity: legalSeverity })
      ]);
      const legalFindings = [...licenseScan.findings, ...piiScan.findings];
      findings.push(...legalFindings);
      if (legalFailMode && legalFindings.length > 0) {
        hardFailed = true;
      }
      commands.push(`cumplimiento legal/licencias/PII (${piiScan.filesScanned} archivos)`);
      outputs.push(`${piiScan.disclaimer} Hallazgos: ${legalFindings.length}.`);
    }

    // 5. Perfil opcional Compliance UE (--compliance eu / itv.config.json) — siempre orientativo (warn)
    if (context.compliance?.includes('eu')) {
      const euScan = await scanEuCompliance(repoPath);
      commands.push(`compliance UE opt-in (${euScan.filesScanned} archivos)`);
      findings.push(...euScan.findings);
      outputs.push(
        `${euScan.disclaimer} Hallazgos orientativos: ${euScan.findings.length}.`
      );
    }

    // 6. Aplicar excepciones justificadas de itv.config.json
    const finalized = finalizeStationFindings(
      findings,
      context.ruleExceptions,
      hardFailed,
      outputs
    );
    const effectiveFindings = finalized.findings;
    hardFailed = finalized.hardFailed;
    const status = finalized.status;
    const summary = hardFailed
      ? 'Seguridad comprometida: se detectaron CVEs, credenciales o bloqueos críticos. Push bloqueado.'
      : effectiveFindings.length > 0
        ? `Sin CVEs críticos ni secretos expuestos, con ${effectiveFindings.length} observación(es) de endurecimiento (${checklist.scorePercent}% checklist).`
        : `Seguridad impecable: 0 CVEs, 0 secretos expuestos y checklist técnico al ${checklist.scorePercent}%.`;

    return createStationResult({
      metadata: this.metadata,
      command: commands.join(' && '),
      status,
      durationMs: Date.now() - startedAt,
      summary,
      rawOutput: outputs.filter(Boolean).join('\n\n'),
      findings: effectiveFindings,
      metrics: {
        filesScanned: secretScan.filesScanned,
        checklistScore: `${checklist.scorePercent}% (${checklist.automatedPassed}/${checklist.automatedTotal})`
      },
      securityChecklist: checklist
    });
  }
}
