# ADR-006: Motor declarativo de invariantes de datos y negocio (`itv.invariants.json`)

- **Fecha:** 2026-12-27
- **Estado:** Aceptado

## Contexto
Con las Estaciones 1–7 (`v1.11.0`) y la auditoría guiada de código (`#39`, `v1.12.0`), `itv-calidad` cubre calidad estructural, seguridad y análisis adversario del código fuente. Sin embargo, los errores en los **datos reales** (fixtures, snapshots de API, cachés JSON/NDJSON o exportaciones locales) —como claves huérfanas, totales descuadrados, valores fuera de rango, textos corruptos o outliers estadísticos de fuentes externas— seguían fuera de la inspección determinista.

## Decisión
Añadir un motor genérico, declarativo, offline y de solo lectura que se activa únicamente cuando existe `itv.invariants.json` (o un script `test:invariants` al invocar `--invariants` / `audit_data_invariants`):

1. **Dominio puro sin `eval()` ni `new Function()`:**
   - `src/domain/dataInvariants.ts`: contrato versionado (`schemaVersion: "1.0.0"`).
   - `src/domain/safeExpression.ts`: parser aritmético y comparativo recursivo-descendente que protege contra inyección de código, división por cero y acceso a `__proto__`/`constructor`/`prototype`.
   - `src/domain/dataInvariantRules.ts` + `dataInvariantStats.ts`: 6 familias de reglas (`foreign_key`, `sum_equals` / `expression`, `range` / `enum`, `unique`, `string_hygiene` y `group_outlier` basado en Mediana/MAD, manejando también el caso `MAD === 0`).
2. **Carga segura y escape hatch multi-stack:**
   - `src/infrastructure/config/loadDataInvariantsConfig.ts`: validación anti path-traversal (`resolveSafeRepoPath`), soporte JSON (`recordsPath`) y NDJSON con límites estrictos de tamaño y registros.
   - `src/application/RunDataInvariantsAudit.ts` + `CustomInvariantsRunner.ts`: soporte opcional para `customCommand` (validando ausencia de metacaracteres de shell y usando `spawn` con `shell: false`) o `test:invariants` nativo.
3. **Separación de severidades e integración retrocompatible:**
   - `severity: "error"` bloquea el push (`DESFAVORABLE`); `severity: "warn"` informa sin bloquear (`APTO_CON_OBSERVACIONES`, por defecto en `group_outlier`).
   - Sin `itv.invariants.json`, `run_itv` y `--fast` mantienen exactamente su comportamiento y tiempos actuales.
   - Integrado en reportes Markdown, JSON, SARIF 2.1.0 (`itv/data-invariants/...`), MCP (`audit_data_invariants` con `readOnlyHint: true`) y CLI (`--invariants`), más un puente en `prepare_domain_invariant_audit` (`SuggestDataInvariantsDraft.ts`) para sugerir un borrador inicial.

## Consecuencias
- **Positivas:** permite blindar contratos de datos de e-commerce, ERP, fintech, SaaS o datos abiertos con 0 API keys y 0 red en `pre-push`, reutilizando la misma infraestructura segura.
- **Trade-offs:** el evaluador `expression` se acota intencionadamente a aritmética y comparaciones numéricas para garantizar seguridad y simplicidad; reglas imperativas complejas deben delegarse a `customCommand` o `test:invariants`.
