# MEMORY.md — ITV de Código

## Contexto General
- **Proyecto:** ITV de Código — MCP App & Auditor Local (`itv-calidad`, repo GitHub: `https://github.com/20Luisma/itv-calidad`).
- **Objetivo:** Herramienta **100% local y de solo lectura** (**Extensión de Barra Lateral VS Code / Open VSX + MCP App interactiva embebida + Servidor MCP Stdio + Dashboard Web SSE + CLI / Hook `pre-push`**) que inspecciona cualquier repositorio local **antes de hacer `git push`** pasando por **7 estaciones reales de calidad, seguridad y observabilidad**, explicando qué audita cada estación, por qué importa y cómo corregir los fallos.
- **Origen:** Surge tras auditar y pulir el proyecto `20Luisma/marvel` y detectar el valor de tener un auditor determinista y visual en local para flujos con agentes de IA, sin cajas negras ni cuentas obligatorias.
- **Restricciones clave:** 0 cuentas obligatorias (integraciones SonarCloud/Sentry/GitHub opcionales vía `.env` local `chmod 600`), 0 tokens pagos, solo lectura sobre el repo inspeccionado, cero falsos verdes, 0 CVEs propios, sin la palabra "Didáctica" en UI/CLI/docs.

## Arquitectura Técnica
- **Stack:** Node.js (LTS) + TypeScript (`strict: true`, `exactOptionalPropertyTypes: true`, `noUncheckedIndexedAccess: true`) + `@modelcontextprotocol/sdk` + `@modelcontextprotocol/ext-apps` + `esbuild` + Vitest 5 (`@vitest/coverage-v8`) + Playwright E2E + servidor HTTP/SSE nativo (`node:http`) + UI Web modular (`public/`) con CSP estricta sin inline scripts ni inline styles.
- **Capas:**
  - `src/domain/`: `types.ts`, `catalog.ts`, `report.ts` (puro, sin Node/HTTP).
  - `src/application/`: `DetectRepoStack.ts` (PHP/Node/Python + mixtos + vanilla sin manifiesto), `RunItvInspection.ts` (cámara lenta + eventos + AbortSignal), `ExportReportMarkdown.ts`.
  - `src/infrastructure/`: `SafeCommandExecutor.ts` (`spawn` con `shell: false`, timeouts, `AbortSignal`, `stripAnsi`), `NativeFolderPicker.ts` (macOS Finder, Windows PowerShell, Linux zenity/kdialog), `RepoFileWalker.ts`, `config/loadDotEnv.ts` (`.env` `chmod 600` sin exponer tokens), `integrations/` (`SonarCloudClient.ts`, `SentryApiClient.ts`, `GitHubSecurityClient.ts`), `scanners/` (`SecretAndIpScanner.ts`, `SecurityChecklistScanner.ts`, `StaticHtmlA11yScanner.ts`, `CodeHealthSonarScanner.ts`, `ObservabilitySentryScanner.ts`) y `stations/` (7 estaciones + `stationHelpers.ts`).
  - `src/interfaces/`:
    - CLI (`cli/parseArgs.ts`, `cli/index.ts`)
    - Web/SSE (`web/httpApp.ts`, `web/server.ts`) + Dashboard `public/`
    - **MCP Server + MCP App (`mcp/server.ts`, `mcp/handlers.ts`, `mcp/ui/{template.html,styles.css,render.ts,app-client.ts}`):** versión `1.3.0`, recurso `ui://itv-calidad/app.html` compilado por `scripts/build-mcp-app.mjs` a `dist/interfaces/mcp/app.html` (`npm run build`), 3 herramientas (`run_itv`, `get_security_checklist`, `list_itv_stations`) con `annotations` oficiales MCP (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`), entrypoints `aux_pane` y `global` en Antigravity, registrado en `/Users/admin/.gemini/antigravity/mcp_config.json`.
    - **Extensión de Barra Lateral VS Code / Open VSX (`extensions/vscode-itv/`):** paquete `20luisma.itv-calidad-vscode` v1.3.0 empaquetado con `esbuild` + `zip -qrX` (`scripts/build-vscode-extension.mjs`, `<GalleryFlags>Public</GalleryFlags>`), árbol interactivo de 7 estaciones, cabina Webview con CSP `nonce`, KPI `InspectionScope` y panel **⚙ Integraciones** cifrado con `SecretStorage`.
  - **Hook portable `pre-push` (`.githooks/pre-push`):** ejecuta auto-ITV local (`--fast`) antes de cada push sin consumir tokens de IA (`git config core.hooksPath .githooks`).
- **CI / GitHub Actions:** `.github/workflows/ci.yml` en `ubuntu-24.04` (con `workflow_dispatch` y `paths-ignore` para docs, instala `@rolldown/binding-linux-x64-gnu` con `--no-save` para evitar npm bug #4828 sin contaminar `package.json`), pasando `typecheck`, `test:coverage`, `e2e`, `audit:deps` y auto-ITV en verde.
- **ADRs:**
  - `docs/adr/ADR-001-arquitectura-itv-didactica.md`
  - `docs/adr/ADR-002-checklist-diligencia-debida-seguridad.md`
  - `docs/adr/ADR-003-estacion-7-sonar-observabilidad.md`

## Estado Actual y Próximos Pasos
- **Estado actual (`v1.7.0` en `main` — 100% Issues cerrados vía PRs `#5`–`#9`, `#12`–`#13`, `#15`–`#17`, `#19`, `#21`, `#23` con CI en verde):**
  - Auto-ITV propia en **7/7 APTO** (`0 observaciones · 0 desfavorables · 0 omitidas`): `tsc --noEmit` 0 errores (motor + extensión), **63/63 tests (14 archivos) · 86.27% cobertura** Vitest (>75% gate), **0 CVEs**, **Checklist 6/6 (100%)**, **Playwright E2E** y **0 duplicados DRY**.
  - **6 stacks nativos:** **Node/TS · PHP · Python · .NET/C# · Go · Flutter/Dart**.
  - **Novedades `v1.7.0` (PRs `#15`–`#23`):**
    - **Docker Multi-Arch GHCR (`ghcr.io/20luisma/itv-calidad`):** `Dockerfile` multi-stage no-root (`node:22-alpine`, `USER node`, `:ro`), `.dockerignore`, workflow `.github/workflows/docker.yml` (`linux/amd64` + `linux/arm64`) y detección didáctica `warn` para `EROFS` / binarios nativos en E3 y E5 (PRs `#15`, `#16`, `#17`).
    - **Gobernanza Open-Source:** `CHANGELOG.md`, `.github/ISSUE_TEMPLATE/{bug_report,feature_request}.yml`, `.github/PULL_REQUEST_TEMPLATE.md` (PR `#19`).
    - **SARIF 2.1.0 (`--sarif`):** `src/application/ExportReportSarif.ts`, flag `--sarif` en CLI y `sarif-file`/`sarif-path` en `action.yml` para GitHub Code Scanning (PR `#21`).
    - **Configuración declarativa por repo:** `src/infrastructure/config/loadRepoItvConfig.ts` (`itv.config.json` / `.itvrc.json`) integrado en `RunItvInspection` con precedencia CLI > config > defaults (PR `#23`).
  - **Seguridad y reglas en Mac:** Regla 13 (Modo Repo Externo / Cliente) añadida en `~/.gemini/GEMINI.md` + **Escudo Global de Git** (`~/.githooks-global/{pre-commit,pre-push}`) bloqueando archivos personales, `/Users/admin/` y push directo a `main/master/production` en repos externos.
  - **Distribución y credibilidad (`v1.6.2` publicada):**
    - **npm (`1.6.2` live):** `npx -y itv-calidad . --fast --lang en` / `--mcp` / `--init-hook`.
    - **VS Code Marketplace (`1.6.2` subida, 2 instalaciones únicas reales)** + **Open VSX (`1.6.2` subida)** + **GitHub Release `v1.6.2`** + **GitHub Marketplace Action**.
    - **Perfil GitHub `20Luisma/20Luisma`:** cabecera SVG animada propia (claro/oscuro), proyectos destacados arriba, trayectoria honesta (web desde 2008, apps/IA desde 2023) y disponibilidad full-time clara.
    - **Directorios & comunidad:** **Glama.ai** verificado (`by 20Luisma ✓`, **TDQS A**, icono oficial), **M8ven Trust Index B · Emerging**, PR oficial **`punkpeye/awesome-mcp-servers#21012`**, Discord oficial MCP (`#showcase`) y envío editorial confirmado en **`console.dev`**.
    - **Regla global actualizada:** flujo `Issue → rama → PR con CI verde → Merge` añadido a `~/.gemini/GEMINI.md` para repos públicos/open-source.
- **Próximos pasos:**
  - Programar post en **LinkedIn** (martes 09:00–09:30 hora España) con `docs/assets/itv-vscode-demo.gif`.
  - Lanzar **Show HN** (martes–jueves 14:30–16:30 hora España).
  - Seguimiento del PR `punkpeye/awesome-mcp-servers#21012` y respuesta editorial de `console.dev`.

## Historial de Sesiones
- **2026-11-23 (Sesión 1):** Bootstrap inicial del proyecto (`AGENTS.md`, `MEMORY.md`, `ADR-001`, `.agents/`).
- **2026-11-23 (Sesión 2):** Implementación de 7 estaciones, Checklist OWASP/RGPD (`ADR-002`), Estación 7 Sonar/Sentry/GitHub (`ADR-003`), Dashboard dark mode WCAG 2.1 AA, Playwright E2E, selector de carpetas multiplataforma y publicación en GitHub.
- **2026-11-23 / 2026-11-24 (Sesión 3):** Servidor MCP Stdio + **MCP App interactiva embebida** (`ui://itv-calidad/app.html`), CI GitHub Actions en verde, README bilingüe (`README.md` español neutro + `README.en.md` inglés) con GIFs de Extensión y MCP App, About + 17 topics en GitHub, **Extensión VS Code Marketplace publicada (`20luisma.itv-calidad-vscode` v1.3.0)** con panel **⚙ Integraciones** (`SecretStorage`), **`InspectionScope`** (`full` / `partial` / `diagnostic-only`) + 3 tests nuevos (**84.9% cobertura · 7/7 APTO · 0 CVEs**), `AGENTS.md` sincronizado y **`SECURITY.md`** bilingüe.
- **2026-11-27 (Sesión 4):** Publicación en **Open VSX Registry** (`v1.3.0`, fix `zip -qrX` y verificación namespace `20luisma`), activación de hook portable `.githooks/pre-push` (`605d6a1`), cumplimiento especificación MCP + **M8ven Trust Index** (`annotations` booleanas en las 3 herramientas en `src/interfaces/mcp/server.ts`, tests de contrato en `tests/mcp-handlers.test.ts`, timeout SSE 20s en `tests/http-server.test.ts` → **39/39 tests · 84.54% cobertura**), claim + badge verificado M8ven (`9f653ea`), perfil GitHub `20Luisma` actualizado y publicación en vivo en el **Discord oficial de Model Context Protocol** (`#showcase`).
- **2026-11-28 (Sesión 5):** Lanzamientos `v1.4.0` → `v1.6.2` (npm, VS Code Marketplace, Open VSX, GitHub Actions Marketplace, Glama TDQS A, M8ven B, PR `awesome-mcp-servers#21012`, `console.dev`), 6 stacks nativos (`.NET/C#`, Go, Flutter/Dart + Node/TS, PHP, Python), PRs `#5`–`#9` y `#12`–`#13` cerrando todos los issues (`#1`–`#4`, `#10`–`#11`), README ES/EN simplificado con gancho `npx` y perfil `20Luisma/20Luisma` con cabecera SVG animada propio modo claro/oscuro.
