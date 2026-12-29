# ADR-007: Endurecimiento determinista de Estaciones 4 y 6 y excepciones justificadas

- **Fecha:** 2026-12-29
- **Estado:** Aceptado

## Contexto
Las auditorías adversariales y verificaciones en producción del ecosistema (`20Luisma/mcp-creawebes`) detectaron riesgos recurrentes que no estaban cubiertos por los linters ni por tests con mocks:
- `localStorage` sin `try/catch` (puede lanzar `SecurityError` en modo privado o iframes aislados) y modales `aria-modal="true"` sin retención de foco (`Tab` / `Shift+Tab`).
- Scripts de despliegue con `DEPLOY_USER` cayendo en `root` por defecto y URLs locales usando puertos prohibidos por WHATWG Fetch (como `4190`) en Node.js con `fetch()`.
- Extracción del primer valor de `X-Forwarded-For` (falsificable por el cliente), direcciones IPv4 públicas en archivos rastreados por Git (incluidos `.md` y respaldos), memoria operativa versionada (`MEMORY.md` / `memory_backups/`), healthchecks estáticos (`ok` fijo) y APIs HTTP sin rate limit visible.

## Decisión
Incorporar cuatro escáneres modulares, 100 % locales y de solo lectura, más un mecanismo explícito y auditable de excepciones (`ruleExceptions`) en `itv.config.json`:

1. **`UiResilienceScanner.ts` (Estación 6, `warn`):** `unsafe-local-storage` y `aria-modal-no-focus-trap` (reconoce `<dialog>.showModal()`, manejadores `Tab`/`Shift+Tab` y librerías estándar de focus trap).
2. **`TrackedPublicIpScanner.ts` (Estación 4):** `public-ipv4-tracked` (`error` bloqueante sobre `git ls-files`, excluyendo lockfiles, versiones de 4 dígitos, user-agents y todos los rangos reservados/privados/documentación/multicast) y `tracked-memory-files` (`warn` para `MEMORY.md` y `memory_backups/`).
3. **`InfraRuntimeScanner.ts` (Estación 4, `warn`):** `deploy-user-root` (consolidando `#44` y `#45` sin duplicación) y `whatwg-bad-port` (puertos bloqueados por undici/WHATWG Fetch cuando Node usa `fetch()`).
4. **`HttpSecurityScanner.ts` (Estación 4):** `xff-first-hop` (`error` bloqueante al extraer primer elemento de `X-Forwarded-For`), `static-healthcheck` (`warn`) y `api-no-rate-limit` (`warn`).
5. **Excepciones justificadas (`src/domain/ruleExceptions.ts`):** `ruleExceptions` en `itv.config.json` exige `ruleId` y `reason` obligatorios (y `file` opcional), evitando silenciamientos globales opacos.

## Consecuencias
- **Positivas:** prevención determinista y temprana de fallos reales de seguridad, infraestructura y accesibilidad antes de `git push`, con severidades diferenciadas y excepciones documentadas.
- **Trade-offs:** las heurísticas estáticas sobre `localStorage`, `aria-modal`, `health` y rate limit pueden requerir excepciones justificadas en servidores locales de escritorio (ej. `127.0.0.1`), cubiertas limpiamente por `ruleExceptions`.
