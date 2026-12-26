# ADR-005: Auditoría guiada de invariantes de dominio (0 API keys)

- **Fecha:** 2026-12-26
- **Estado:** Aceptado

## Contexto
Las 7 estaciones deterministas de `itv-calidad` detectan en segundos errores de sintaxis, tipos, pruebas/cobertura, seguridad/CVEs, E2E, accesibilidad WCAG y deuda técnica/DRY. Sin embargo, los errores lógicos de negocio —como doble contabilización por proximidad geométrica, condiciones de frontera en redondeos o fechas UTC, fugas anti-IDOR o nulos silenciados— suelen escapar a los linters estáticos y a los tests centrados solo en el camino feliz.

Integrar llamadas a LLMs externos dentro del binario rompería los principios fundacionales del proyecto: **0 API keys obligatorias**, **0 coste**, **100 % determinismo** en el hook `pre-push` y **solo lectura** sobre el repositorio inspeccionado.

## Decisión
Añadir una capacidad opcional, desacoplada y de solo lectura que genera un *brief* determinista de auditoría de dominio y delega el razonamiento adversario al modelo que el usuario ya ejecuta en su IDE (vía MCP):

1. **Dominio puro (`src/domain/domainAudit.ts` y `domainAuditTemplates.ts`):** contrato versionado (`schemaVersion: "1.0.0"`) con `readOnly: true`, runner detectado, límites explícitos, archivos priorizados, checklist de invariantes, plantilla reproducible y pasos para el agente.
2. **Clasificador determinista (`src/infrastructure/scanners/DomainRiskClassifier.ts`):** cinco heurísticas declarativas (`geospatial-proximity`, `aggregation-double-count`, `rounding-division-dates`, `authorization-idor` y `null-error-handling`). Cuando detecta proximidad geométrica junto con iteración/conteo, genera automáticamente una propuesta de prueba sintética de 3 puntos para detectar doble contabilización (p. ej. radio `18 m` → entidades A y B a `15 m`, entidad C a `20 m`).
3. **Extractor de contexto (`src/application/PrepareDomainAuditBrief.ts` + `DetectTestRunner.ts`):** prioriza `git diff --name-only` (con `--diff-base` validado), luego directorios de dominio (`src/domain/`, `domain/`, `usecases/`, `services/`) y finalmente código elegible, respetando `maxFiles` y `maxBytesPerFile` en solo lectura y detectando el runner nativo (`vitest`, `jest`, `node --test`, `pytest`, `phpunit`, `go test`, `flutter/dart test`, `dotnet test`).
4. **Exposición desacoplada:** herramienta MCP `prepare_domain_invariant_audit` (`readOnlyHint: true`), MCP Prompt `audit_domain_invariants` y CLI `--domain-brief` (alias `--logic-brief` y subcomando `audit-brief <ruta>`), en español neutro e inglés.
5. **Sin impacto en el gate `pre-push`:** las 7 estaciones actuales, `--fast` y el contrato `InspectionReport` permanecen intactos.

## Consecuencias
- **Positivas:** permite descubrir bugs de negocio reales ejecutando pruebas sintéticas en el runner nativo sin coste ni API keys propias, y obliga a reportar solo fallos reproducidos (`Entrada -> Esperado -> Obtenido -> Determinismo`).
- **Trade-offs:** las heurísticas estáticas orientan dónde mirar pero no demuestran por sí solas la existencia de un bug; la confirmación real depende de ejecutar las pruebas adversarias generadas en el runner del proyecto.
