# 🛡️ ITV de Código (`itv-calidad`)

> **¿Tu agente de IA dijo «todo funciona» antes de hacer `git push`? Compruébalo en tu propia máquina en 10 segundos.**

🌐 **Idioma / Language:** **🇪🇸 Español (actual)** | [🇬🇧 English](README.en.md)

[![CI — ITV de Código](https://github.com/20Luisma/itv-calidad/actions/workflows/ci.yml/badge.svg)](https://github.com/20Luisma/itv-calidad/actions/workflows/ci.yml)
[![VS Code Marketplace](https://img.shields.io/badge/VS%20Code%20Marketplace-ITV%20de%20C%C3%B3digo-007ACC?logo=visualstudiocode)](https://marketplace.visualstudio.com/items?itemName=20luisma.itv-calidad-vscode)
[![Open VSX Registry](https://img.shields.io/badge/Open%20VSX-Antigravity%20%C2%B7%20Cursor%20%C2%B7%20Windsurf-A60EE5)](https://open-vsx.org/extension/20luisma/itv-calidad-vscode)
[![npm](https://img.shields.io/npm/v/itv-calidad?logo=npm&color=CB3837&label=npm)](https://www.npmjs.com/package/itv-calidad)
[![GitHub Marketplace](https://img.shields.io/badge/GitHub%20Marketplace-Action-2088FF?logo=githubactions&logoColor=white)](https://github.com/marketplace/actions/itv-code-gate-7-station-quality-security-audit)
[![skills.sh](https://img.shields.io/badge/skills.sh-Agent%20Skill-000000?logo=vercel&logoColor=white)](https://www.skills.sh/20luisma/itv-calidad/itv-pre-push-gate)
[![Glama MCP](https://img.shields.io/badge/Glama%20MCP-TDQS%20A-10B981)](https://glama.ai/mcp/servers/20Luisma/itv-calidad)
[![M8ven Score](https://m8ven.ai/badge/mcp/20luisma-itv-calidad-ksuhsn?v=c7fd12a82c8e9dddf091f2381441116a)](https://m8ven.ai/mcp/20luisma-itv-calidad-ksuhsn?s=readme)

### Pruébalo ahora en 1 línea *(sin instalar nada, sin cuentas, 100% solo lectura)*

```bash
npx -y itv-calidad . --fast
```

Detecta automáticamente tu proyecto (**Node/TS, PHP, Python, .NET/C#, Go, Flutter/Dart o Rust**) y revisa **sintaxis, tipos, tests, secretos filtrados, CVEs, accesibilidad y deuda técnica** antes de subir código a Git. **Nunca modifica ni borra tus archivos.**

- 🧩 **¿Prefieres botones en tu editor?** [Instalar en VS Code](https://marketplace.visualstudio.com/items?itemName=20luisma.itv-calidad-vscode) · [Instalar en Cursor / Windsurf / Antigravity](https://open-vsx.org/extension/20luisma/itv-calidad-vscode)
- 🤖 **¿Usas agentes IA (MCP) o GitHub Actions?** Configúralo en 1 línea con `npx -y itv-calidad --mcp` o `uses: 20Luisma/itv-calidad@v1.15.0`.

![Demo en vivo de la extensión de barra lateral ITV de Código (7 estaciones + semáforo + árbol de hallazgos)](docs/assets/itv-vscode-demo.gif)

### Elige cómo usarlo *(mismo motor de 7 estaciones)*

| Si quieres… | Usa esto | Empezar en 10 segundos |
|---|---|---|
| **Probarlo ya en cualquier carpeta** | **CLI (`npx`)** | `npx -y itv-calidad . --fast` |
| **Botón visual en la barra lateral de tu IDE** | **Extensión VS Code / Open VSX** | [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=20luisma.itv-calidad-vscode) · [Open VSX](https://open-vsx.org/extension/20luisma/itv-calidad-vscode) |
| **Que tu agente IA lo ejecute antes de pushear** | **Servidor MCP + MCP App** | `npx -y itv-calidad --mcp` ([ver guía](#opción-1--mcp-app-interactiva-y-servidor-mcp-antigravity-cursor-claude-code)) |
| **Frenar cada `git push` automáticamente** | **Hook `pre-push` (0 tokens)** | `npx -y itv-calidad --init-hook` |
| **Comentar el semáforo en cada Pull Request** | **GitHub Action oficial** | `uses: 20Luisma/itv-calidad@v1.15.0` |
| **Auditar en contenedor aislado (`:ro`)** | **Imagen Docker (GHCR)** | `docker run --rm -v "$PWD":/repo:ro ghcr.io/20luisma/itv-calidad /repo --fast` |
| **Instalar como Agent Skill (Claude · Codex · Gemini)** | **Agent Skill (`SKILL.md`)** | `npx skills add 20Luisma/itv-calidad` |

---

## ¿Qué hace realmente (y qué NO hace)?

### Lo que SÍ hace (100% real, cero simulaciones)
- **Ejecuta herramientas reales** sobre tu repositorio local (**Node.js/TypeScript, PHP, Python, .NET/C#, Go, Flutter/Dart o Rust**, incluidos repos mixtos o sin manifiesto) respetando sus códigos de salida reales (**cero falsos verdes**).
- **Bloquea el push (`exit code != 0`)** si falla cualquier estación obligatoria (sintaxis, tipos, tests/cobertura, CVEs/secretos, E2E o accesibilidad crítica).
- **Omite con honestidad (`OMITIDA`)** las estaciones que no aplican al stack del proyecto (por ejemplo, si no tiene Playwright), explicándote cómo agregarlas si quieres.
- **Mide el alcance y confianza del diagnóstico (`Inspección completa`, `Inspección parcial` o `Solo diagnóstico estático`):** nunca confunde *"0 fallos en lo poco que se pudo medir"* con *"listo para producción"*, avisando explícitamente qué capas críticas faltan (tipos, tests o E2E).
- **Genera un Checklist de Tranquilidad / Diligencia Debida en Seguridad** (basado en OWASP ASVS Nivel 1 y medidas técnicas del Art. 32 RGPD) y te permite **exportar la evidencia fechada en Markdown (`.md`), JSON (`.json`) o SARIF 2.1.0 (`.sarif`)**.
- **Perfil opcional de Compliance Técnico UE (`--compliance eu`, apagado por defecto):** disponible en CLI, `itv.config.json`, GitHub Action y mediante checkbox en la **Extensión VS Code, MCP App y Dashboard Web**; añade avisos orientativos (`warn`, nunca bloqueantes) para trackers sin CMP (**RGPD / ePrivacy**), formularios con datos personales sin privacidad (**RGPD**), integraciones de IA en vistas web sin aviso de transparencia (**EU AI Act**) y pasarelas de pago sin aviso legal (**LSSI-CE**), enlazando **EAA** con la Estación 6 (WCAG 2.1 AA).
- **Controles locales de cumplimiento legal, licencias y PII (Estación 4, Issue #36):** 100 % locales y sin red, en modo `OBSERVACIONES` por defecto (configurables vía `legalChecks` en `itv.config.json` con `enabled`, `requireLegalFiles` y `failOnFindings`): verifica presencia de `LICENSE` y `SECURITY.md`, detecta licencias copyleft fuertes (`AGPL`/`GPL`) en dependencias de ejecución de `package-lock.json` y `composer.lock` en proyectos permisivos/propietarios, escanea PII accidental (DNI/NIE con dígito de control módulo 23, correos fuera de dominios reservados y teléfonos `+34`) y recuerda atribuir fuentes al consumir datasets públicos oficiales. *Verificación técnica de diligencia debida: no sustituye asesoramiento jurídico formal.*
- **Auditoría guiada de invariantes de dominio (`--domain-brief` / MCP `prepare_domain_invariant_audit`, Issue #39):** genera en solo lectura y con **0 API keys** un brief determinista (archivos priorizados desde `git diff` y dominio, 5 heurísticas de riesgo de negocio, runner de tests detectado y plantilla `Entrada -> Esperado -> Obtenido -> Determinismo`) para que tu agente IDE escriba y ejecute pruebas adversarias reproducibles sin ralentizar el hook `pre-push`.
- **Motor declarativo de invariantes de datos y negocio (`itv.invariants.json` / MCP `audit_data_invariants`, Issue #41):** 100 % local, offline y retrocompatible (sin impacto si el repo no define `itv.invariants.json`). Evalúa 6 familias de reglas sobre JSON/NDJSON (`foreign_key`, `sum_equals`/`expression` sin `eval()`, `range`/`enum`, `unique`, `string_hygiene` y `group_outlier` por mediana/MAD), soporta `customCommand` / `test:invariants` seguro y distingue entre errores bloqueantes (`DESFAVORABLE`) y avisos (`OBSERVACIONES`).
- **Cabina visual embebida en tu IDE (MCP App):** al ejecutar `run_itv` en Antigravity, se renderiza directo en el chat (y en el panel lateral **`+`**) una cabina dark interactiva con semáforo LED, escaneo animado, detalle por estación, re-escaneo en 1 clic y botón **"Arreglar con agente"**.

### Lo que NO hace (transparencia ante todo)
- **Es un complemento a GitHub Actions / CI, no un reemplazo:** actúa como **primera barrera local rápida** antes del `git push` (evita subir secretos, errores de tipos o CVEs al repo), pero en equipos o despliegues a producción sigue siendo recomendable mantener CI en la nube (entorno limpio reproducible + *Branch Protection*).
- **No reemplaza** un pentest profesional, un SAST enterprise (SonarQube / CodeQL / Semgrep) ni una auditoría de seguridad formal para sistemas críticos o banca.
- **No constituye asesoramiento legal:** el bloque operativo/contractual del checklist (DPA, backups, plan 72h) es una guía técnica de buenas prácticas basada en OWASP/RGPD.
- **Ejecutar únicamente sobre repositorios propios o de confianza:** las Estaciones 3 y 5 ejecutan las pruebas del proyecto (`npm test`, `phpunit`, `pytest`, `cargo test`, Playwright). En Rust, Cargo también puede ejecutar scripts de compilación (`build.rs`) desde la Estación 2. Aísla los repositorios desconocidos en un contenedor o una VM.
- **No instala ni modifica dependencias en el repo inspeccionado:** utiliza los binarios disponibles en tu máquina o en `node_modules`/`vendor` del propio proyecto.
- **Compatible con macOS, Windows y Linux:** el botón **Examinar…** abre el selector nativo de carpetas en los 3 sistemas (Finder en macOS, Explorador vía PowerShell en Windows y `zenity`/`kdialog` en Linux), y también puedes pegar cualquier ruta a mano o usar el CLI.

---

## Requisitos

- **Node.js `>= 20`** (LTS recomendado) y `npm`.
- Las herramientas del stack que quieras auditar en tu máquina local (solo las que uses):
  - **Node / TypeScript:** `npm`, `tsc` (del proyecto), `vitest`/`jest` (del proyecto).
  - **PHP:** `php`, `composer`, `vendor/bin/phpstan`, `vendor/bin/phpunit`.
  - **Python:** `python3`, `pytest`, `mypy` o `ruff`, `pip-audit`.
  - **.NET / C#:** `dotnet` (`dotnet build`, `dotnet test`, `dotnet list package --vulnerable`).
  - **Go:** `go` (`go vet`, `go test -cover`), `govulncheck`.
  - **Flutter / Dart:** `dart` (`dart analyze`), `flutter test` / `dart test`.
  - **Rust / Cargo:** con `Cargo.toml` en la raíz, las Estaciones 1–3 ejecutan `cargo metadata`, `cargo clippy` (o `cargo check` si falta Clippy) y `cargo test`. Cargo usa `--offline --locked` y un directorio temporal de compilación. Para compilar y ejecutar pruebas, prepara antes un `Cargo.lock` actualizado y las dependencias en la caché local.
  - **Opcional (WCAG 2.1 AA en vivo sobre URL local):** `npm install -g pa11y` (en macOS/Windows/Linux autodetecta Chrome/Chromium/Brave si ya lo tienes instalado).

---

## Instalación Rápida

**Sin clonar el repositorio (`npx`, recomendado para CLI y MCP):**
```bash
# Inspeccionar el repositorio actual en modo rápido
npx -y itv-calidad . --fast

# Instalar el hook portable pre-push en 1 comando (0 tokens)
npx -y itv-calidad --init-hook

# Iniciar el servidor MCP Stdio (+ MCP App embebida)
npx -y itv-calidad --mcp
```

**En GitHub Actions (comentario automático en Pull Requests):**
```yaml
- uses: 20Luisma/itv-calidad@v1.15.0
  with:
    min-coverage: '75'
    lang: 'es'
```

**Desde código fuente (local):**
```bash
git clone https://github.com/20Luisma/itv-calidad.git
cd itv-calidad
npm install
npm run build
```

---

## Opción 1 — MCP App Interactiva y Servidor MCP (Antigravity, Cursor, Claude Code)

`itv-calidad` incluye un **MCP Server oficial por Stdio** con **MCP App visual embebida** (`ui://itv-calidad/app.html`). En **Antigravity**, cada vez que el agente ejecuta `run_itv`, ves la cabina animada directo en el chat o desde el botón **`+`** del panel lateral sin abrir el navegador.

![Demo en vivo de ITV de Código MCP App embebida en Antigravity](docs/assets/itv-mcp-demo.gif)

### 1. Registrar el servidor MCP en tu IDE / Agente
- **Antigravity:** `~/.gemini/antigravity/mcp_config.json` *(tras editarlo, reinicia Antigravity completamente para cargar la MCP App)*
- **Cursor:** `.cursor/mcp.json` o `~/.cursor/mcp.json`
- **Claude Desktop / Claude Code:** `claude_desktop_config.json` o:
  ```bash
  claude mcp add itv-calidad -- npx -y itv-calidad --mcp
  ```

```json
{
  "mcpServers": {
    "itv-calidad": {
      "command": "npx",
      "args": ["-y", "itv-calidad", "--mcp"],
      "env": {
        "SONAR_TOKEN": "(opcional)",
        "SENTRY_AUTH_TOKEN": "(opcional)",
        "SENTRY_ORG": "(opcional)",
        "SENTRY_PROJECT": "(opcional)",
        "GITHUB_TOKEN": "(opcional)"
      }
    }
  }
}
```
*(Si prefieres ejecutarlo desde un clon local sin `npx`, usa `"command": "node"` y `"args": ["/ruta/absoluta/a/itv-calidad/dist/interfaces/mcp/server.js"]`. El bloque `"env"` es 100% opcional: si lo quitas, funciona igual en local sin cuentas.)*

### 2. Orden de lanzamiento automático para `GEMINI.md` (o `AGENTS.md` / `CLAUDE.md`)

Pega esta regla en tu `~/.gemini/GEMINI.md` (global) o en el `AGENTS.md` / `CLAUDE.md` de tus proyectos para que tu agente dispare la ITV **automáticamente antes de cada `git push`, tag o deploy**:

```markdown
## Gate ITV Automático (Pre-Push / Pre-Deploy)
Antes de cualquier `git push` a `main`, creación de tag estable o despliegue a producción:
1. Invocar la herramienta MCP `itv-calidad` → `run_itv` pasando la ruta absoluta del proyecto (`repoPath`).
   *(Fallback CLI solo si el MCP no estuviera disponible: `cd /ruta/absoluta/a/itv-calidad && npm run itv -- <ruta_proyecto> --fast`)*.
2. **DESFAVORABLE (Estaciones 1–4: sintaxis, tipos, tests/cobertura, seguridad/secretos/CVEs):** BLOQUEA el push/deploy. Corregir los hallazgos y re-verificar antes de salir.
3. **OBSERVACIONES (Estaciones 5–7: E2E, WCAG, deuda técnica/observabilidad):** reportar resumen en 1 línea y preguntar si pulir antes de cerrar la entrega.
```

### 3. Herramientas MCP expuestas
| Herramienta | Qué hace |
|---|---|
| `run_itv` | Ejecuta las 7 estaciones sobre `repoPath`, renderiza la **cabina visual interactiva** en Antigravity (`ui://itv-calidad/app.html`) con toggle opcional **Compliance UE** y devuelve el reporte estructurado (`json` o `markdown`, con `minCoverage`, `targetUrl` y `compliance: ["eu"]` opcionales). |
| `get_security_checklist` | Ejecuta la Estación 4 y devuelve el Checklist OWASP ASVS Nivel 1 / RGPD Art. 32. |
| `list_itv_stations` | Lista las 7 estaciones y su guía técnica sin ejecutar comandos. |
| `prepare_domain_invariant_audit` | Genera en solo lectura un brief determinista (0 API keys) de invariantes de dominio, runner de tests detectado y propuestas de pruebas adversarias (`es`/`en`). |
| `audit_domain_invariants` *(MCP Prompt)* | Guía al agente paso a paso para diseñar y ejecutar pruebas sintéticas adversarias en el runner nativo y reportar solo fallos reproducidos (`Entrada -> Esperado -> Obtenido -> Determinismo`). |
| `audit_data_invariants` | Evalúa en solo lectura las reglas declarativas de `itv.invariants.json` sobre archivos JSON/NDJSON locales (y opcionalmente `test:invariants` / `customCommand`) con 0 API keys. |
| `itv-pre-push-gate` *(MCP Prompt + Resource)* | Entrega la skill oficial `SKILL.md` directamente desde el servidor MCP (`skill://itv-calidad/itv-pre-push-gate/SKILL.md` y prompt `/itv-calidad:itv-pre-push-gate` en Claude Code, VS Code, Cursor y Antigravity). |

---

## Opción 2 — Dashboard Web Local (cámara lenta vía SSE)

```bash
npm run start
# Abrir en el navegador: http://127.0.0.1:4173
```

Desde el Dashboard puedes:
1. Elegir cualquier proyecto local con el botón **Examinar…** (macOS, Windows y Linux) o pegando su ruta absoluta.
2. *(Opcional)* Pegar una **URL local viva** (ej. `http://127.0.0.1:3000`) para correr auditoría WCAG 2.1 AA en vivo con `pa11y`.
3. Elegir velocidad (**Cámara lenta 1.2s**, **Normal 0.6s** o **Rápida 0s**) y umbral mínimo de cobertura (default `75%`).
4. Ver avanzar el semáforo y las **7 estaciones** en tiempo real, desplegar cada hallazgo y exportar la evidencia en **`.md`** o **`.json`**.

---

## Opción 3 — Modo CLI (terminal / hook `pre-push`)

```bash
# Inspeccionar el repo actual en cámara lenta
npm run itv -- .

# Inspeccionar cualquier otro repo local en modo rápido
npm run itv -- /ruta/a/tu/proyecto --fast

# Exigir 80% de cobertura mínima y auditar WCAG en vivo sobre URL local
npm run itv -- /ruta/a/tu/proyecto --min-coverage 80 --url http://127.0.0.1:3000

# Exportar informe de evidencia directamente desde terminal
npm run itv -- /ruta/a/tu/proyecto --markdown > itv-evidencia.md
npm run itv -- /ruta/a/tu/proyecto --json > itv-evidencia.json
npm run itv -- /ruta/a/tu/proyecto --sarif > itv-evidencia.sarif

# (Opcional) Activar perfil técnico Compliance UE (RGPD · EU AI Act · LSSI-CE · EAA) — apagado por defecto
npm run itv -- /ruta/a/tu/proyecto --fast --compliance eu

# (Opcional) Generar brief de auditoría de invariantes de dominio en solo lectura (0 API keys)
npm run itv -- /ruta/a/tu/proyecto --domain-brief
npm run itv -- /ruta/a/tu/proyecto --domain-brief --json --diff-base main

# (Opcional) Validar invariantes declarativos de datos locales (itv.invariants.json)
npm run itv -- /ruta/a/tu/proyecto --invariants
npm run itv -- /ruta/a/tu/proyecto --invariants --json
```

El informe `--json` incluye `"schemaVersion": "1.0.0"`. Para bloquear la CI si una estación omite una comprobación por falta de una suite de pruebas, añade esta regla a `itv.config.json` o `.itvrc.json`.

```json
{
  "failOnSkipReasons": ["NO_SUITE_CONFIGURED"]
}
```

De forma independiente, si necesitas suprimir una observación concreta justificada en Estación 4 o 6, puedes declarar `ruleExceptions` verificando primero que la justificación se cumpla realmente en el código:

```json
{
  "ruleExceptions": [
    {
      "ruleId": "api-no-rate-limit",
      "file": "src/interfaces/web/httpApp.ts",
      "reason": "Servidor HTTP local ligado exclusivamente a 127.0.0.1."
    }
  ]
}
```

Solo las omisiones que coincidan con la lista bloquean el push (código de salida `1`). El informe las detalla en `blockingSkips` con el identificador de estación y el código del motivo. Siguen contando como omitidas. Si la lista está vacía o se omite, se conserva el comportamiento habitual. Los códigos desconocidos se ignoran. Con `--sarif`, el motivo del bloqueo se escribe en stderr y stdout conserva el formato SARIF.

**Códigos de salida del CLI:**
- `0` → `APTO` o `APTO_CON_OBSERVACIONES` (habilitado para `git push`).
- `1` → `DESFAVORABLE` (fallo bloqueante detectado).
- `2` → Error de invocación (ej. ruta inexistente).

---

## Opción 4 — Extensión de Barra Lateral (VS Code Marketplace y `.vsix` para Antigravity / Cursor / Windsurf)

Además del MCP App, puedes instalar la **extensión nativa de barra lateral** (con icono de escudo en la barra izquierda, vista en árbol de las 7 estaciones con salto directo a archivo/línea, cabina visual con semáforo, panel **⚙ Integraciones** con `SecretStorage` cifrado y botón en la barra de estado):

- **Instalación en 1 clic desde Visual Studio Code Marketplace (VS Code):**
  👉 **[Instalar ITV de Código en VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=20luisma.itv-calidad-vscode)**
- **Instalación en 1 clic desde Open VSX Registry (Antigravity, Cursor, Windsurf, VSCodium):**
  👉 **[Instalar ITV de Código en Open VSX Registry](https://open-vsx.org/extension/20luisma/itv-calidad-vscode)**
- **Por CLI de VS Code:**
  ```bash
  code --install-extension 20luisma.itv-calidad-vscode
  ```
- **Compilar e instalar el `.vsix` local (Antigravity, Cursor, Windsurf, VS Code):**
  ```bash
  npm run build:vscode
  # Genera: dist/itv-calidad-vscode-1.15.0.vsix
  ```
  Luego en tu IDE: `Cmd/Ctrl + Shift + P` → **Install from VSIX…** → selecciona `dist/itv-calidad-vscode-1.15.0.vsix`.

---

## Las 7 Estaciones de la ITV

| # | Estación | Qué revisa | Herramientas ejecutadas |
|---|---|---|---|
| **1** | **Sintaxis y configuración** | Que el código parsee sin errores y los manifiestos estén sanos | `JSON.parse(package.json)`, `npm run lint` o `node --check`, `composer validate --strict`, `php -l`, `python3 -m py_compile` |
| **2** | **Análisis estático de tipos** | Bugs de tipos, nulos o firmas rotas antes de ejecutar | `tsc --noEmit`, `vendor/bin/phpstan analyse`, `mypy .` / `ruff check .` |
| **3** | **Tests y cobertura** | Suite local automática + *coverage gate* configurable (default `75%`) | `npm run test:coverage` / `npm test`, `vendor/bin/phpunit` / `composer test`, `pytest -q` |
| **4** | **Seguridad, CVEs y Diligencia Debida** | CVEs en dependencias + escáner de credenciales, `X-Forwarded-For[0]`, IPv4 públicas en `git ls-files`, `MEMORY.md` versionado, `DEPLOY_USER=root`, puertos WHATWG Fetch en Node, healthcheck estático, API sin rate limit, `eval()`/`shell: true` + Checklist OWASP/RGPD + archivos legales, licencias `AGPL`/`GPL`, PII y atribución de datos | `npm audit`, `composer audit`, `pip-audit` + escáneres locales propios (`legalChecks` y `ruleExceptions` en `itv.config.json`) |
| **5** | **Pruebas E2E en navegador** | Flujos reales de usuario y casos negativos si el repo tiene suite E2E | `npm run test:e2e`, `npm run e2e` o `playwright test` |
| **6** | **Accesibilidad y calidad UI** | Cumplimiento WCAG 2.1 AA y resiliencia UI en vistas/scripts o URL viva | `npm run test:a11y` / `a11y`, `pa11y --standard WCAG2AA <url>` + escáner estático (`lang`, `alt`, `label`, `button`, `a`, headings, `localStorage` sin `try/catch`, `aria-modal` sin focus trap) |
| **7** | **Deuda Técnica y Observabilidad (Sonar / Sentry / GitHub)** | Análisis local ligero (archivos grandes, complejidad, duplicados DRY, `debugger`/`var_dump`) + auditoría estática Sentry/logs + **integración opcional en vivo con SonarCloud, Sentry y GitHub Security** | Análisis local (0 cuentas) + API opcional SonarCloud / Sentry / GitHub vía `.env` |

### Conectar SonarCloud, Sentry y GitHub Security reales (opcional)
Puedes conectar cualquiera de estas 3 plataformas gratuitas desde el botón **⚙ Integraciones** del Dashboard (se guardan en tu `.env` local con `chmod 600` y se aplican al instante sin reiniciar, actualizando automáticamente el nombre de la Estación 7 a los servicios conectados), o editando `.env` a mano:
```bash
cp .env.example .env
# SONAR_TOKEN · SENTRY_AUTH_TOKEN + SENTRY_ORG + SENTRY_PROJECT · GITHUB_TOKEN
```
- `.env` está protegido en `.gitignore`; los tokens solo se leen en backend y nunca se envían al navegador ni a los reportes exportados.
- Si no conectas ninguno, la herramienta sigue funcionando **100% local sin cuentas**.

---

## Checklist de Tranquilidad / Diligencia Debida en Seguridad

Además de auditar CVEs y secretos, la Estación 4 genera un reporte de diligencia debida con puntaje automático (`0–100%`) dividido en dos bloques:

1. **Controles verificados automáticamente en tu código:**
   - `.gitignore` protege archivos `.env`
   - Ausencia de claves privadas, tokens (`ghp_`, `AKIA`, `sk-`, `sk_live_`) en texto plano
   - Ausencia de IPs de infraestructura en `http://` plano
   - Auditoría de CVEs en 0 vulnerabilidades + lockfile versionado
   - Ausencia de patrones críticos de inyección (`eval()`, `shell: true`)
   - Detección de cabeceras HTTP de endurecimiento (`X-Content-Type-Options`, `X-Frame-Options`, `CSP`, `helmet`, `.htaccess`)
2. **Recordatorio operativo / contractual (fuera del código):**
   - Contrato + DPA (RGPD Art. 28) y limitación de responsabilidad
   - Hashing fuerte (`Argon2id`/`bcrypt`), cookies seguras y MFA en servidores
   - Backups cifrados y plan de respuesta a brechas en 72h (RGPD Art. 33)
   - Archivo de evidencias fechadas de auditorías previas al deploy

---

## Flujo recomendado trabajando con Agentes IA

1. Terminas una feature con tu agente de código.
2. El agente ejecuta `run_itv` vía MCP (o ejecutas la cabina local `npm run start` → **Examinar…** → **Iniciar ITV**, o la extensión de barra lateral en VS Code).
3. Si sale **DESFAVORABLE** u **OBSERVACIONES**, pulsas **"Arreglar con agente"** en la cabina MCP (o **Exportar Evidencia (.md)** en el Dashboard / extensión).
4. El agente corrige cada hallazgo con archivo y línea exacta.
5. Vuelves a pasar la ITV para verificar de forma independiente que quedó **7/7 APTO**.

---

## Arquitectura y Calidad Propia del Repositorio

El propio proyecto sigue Clean Architecture ligera, separación estricta HTML/CSS/JS (con CSP sin inline scripts ni inline styles) y pasa su propia ITV **7/7 APTO**:

```mermaid
flowchart LR
  subgraph Interfaces["Interfaces (mismo núcleo)"]
    CLI["CLI / Hook pre-push"]
    MCP["MCP Server + MCP App"]
    EXT["Extensión VS Code / Open VSX"]
    WEB["Dashboard Web SSE"]
    CI["GitHub Action / Docker (:ro)"]
  end

  APP["Aplicación (DetectRepoStack · RunItvInspection)"]
  DOM["Dominio Puro (types · catalog · report)"]
  INF["Infraestructura (SafeCommandExecutor · 7 Estaciones · Escáneres)"]
  OUT["Salidas (Markdown · JSON + skipReasonCode · SARIF 2.1.0)"]

  CLI --> APP
  MCP --> APP
  EXT --> APP
  WEB --> APP
  CI --> APP
  APP --> DOM
  APP --> INF
  INF --> OUT
```

**Decisiones técnicas clave:**
- **Ejecución segura y solo lectura:** `SafeCommandExecutor` usa `spawn` con `shell: false`, argumentos en array, timeouts y `AbortSignal`; nunca modifica archivos del repositorio inspeccionado.
- **Reducción de falsos positivos:** validación real de dígito de control (módulo 23) en DNI/NIE españoles, exclusión de dominios reservados (`@example.com`, `@test.local`) y omisión de licencias duales permisivas o `devDependencies` al revisar `AGPL`/`GPL`.
- **Doble barrera local + CI:** el hook `pre-push` frena fallos en segundos antes de subir código, y la GitHub Action oficial (con exportación **SARIF 2.1.0** y `skipReasonCode` estable) repite las 7 estaciones en CI sin posibilidad de saltárselas con `--no-verify`.

- `src/domain/` — Tipos puros, catálogo de estaciones y cálculo de veredictos (sin dependencias de Node/HTTP).
- `src/application/` — `DetectRepoStack`, `RunItvInspection` (orquestador + cámara lenta + eventos) y `ExportReportMarkdown`.
- `src/infrastructure/` — `SafeCommandExecutor` (`spawn` con `shell: false` y timeouts), `RepoFileWalker` (solo lectura), escáneres locales, clientes opcionales (SonarCloud, Sentry, GitHub) y las 7 estaciones.
- `src/interfaces/` — CLI (`cli/`), servidor HTTP/SSE nativo (`web/`) + Dashboard modular (`public/`), y **Servidor MCP Stdio + MCP App embebida (`mcp/`)** para agentes IA.
- `extensions/vscode-itv/` — **Extensión nativa de barra lateral** (VS Code Marketplace / Open VSX) con cabina Webview, árbol de 7 estaciones y `SecretStorage` cifrado.

```bash
npm run typecheck       # TypeScript strict (0 errores)
npm run test:coverage   # Suite Vitest aislada + coverage gate (>75%)
npm run audit:deps      # npm audit (0 CVEs)
npm run itv -- . --fast # Auto-inspección 7/7 de la propia ITV
```

## Documentación Técnica
- [AGENTS.md](AGENTS.md) — Protocolo técnico y contratos del proyecto.
- [SECURITY.md](SECURITY.md) — Política de seguridad y modelo de ejecución en repositorios de confianza.
- [docs/adr/ADR-001-arquitectura-itv-didactica.md](docs/adr/ADR-001-arquitectura-itv-didactica.md) — Decisión arquitectónica inicial.
- [docs/adr/ADR-002-checklist-diligencia-debida-seguridad.md](docs/adr/ADR-002-checklist-diligencia-debida-seguridad.md) — Checklist de Tranquilidad / Diligencia Debida.
- [docs/adr/ADR-003-estacion-7-sonar-observabilidad.md](docs/adr/ADR-003-estacion-7-sonar-observabilidad.md) — Estación 7: Calidad Sonar y Observabilidad (Sentry).
- [docs/adr/ADR-004-estacion-4-cumplimiento-legal-licencias-pii.md](docs/adr/ADR-004-estacion-4-cumplimiento-legal-licencias-pii.md) — Estación 4: Cumplimiento legal, licencias, PII y atribución de fuentes.
- [docs/adr/ADR-005-auditoria-guiada-invariantes-dominio.md](docs/adr/ADR-005-auditoria-guiada-invariantes-dominio.md) — Auditoría guiada de invariantes de dominio y pruebas adversarias (0 API keys).
- [docs/adr/ADR-006-motor-declarativo-invariantes-datos.md](docs/adr/ADR-006-motor-declarativo-invariantes-datos.md) — Motor declarativo de invariantes de datos y negocio (`itv.invariants.json`).
- [docs/adr/ADR-007-endurecimiento-estacion4-estacion6-excepciones.md](docs/adr/ADR-007-endurecimiento-estacion4-estacion6-excepciones.md) — Endurecimiento determinista de Estaciones 4 y 6 y excepciones justificadas (`ruleExceptions`).

---

## Auditorías técnicas y reglas a medida para equipos

`itv-calidad` es **100% open-source (MIT) y gratuito**. Si tu equipo necesita una auditoría técnica previa a producción, un plan de remediación priorizado o integrar reglas y gates personalizados en su pipeline de CI (`Node/TS`, `PHP`, `Flutter`), puedes escribir a [martinpallante@gmail.com](mailto:martinpallante@gmail.com).
