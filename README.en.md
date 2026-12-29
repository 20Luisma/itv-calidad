# 🛡️ ITV Code Gate (`itv-calidad`)

> **Did your AI agent say "everything passes" before `git push`? Verify it locally in 10 seconds.**

🌐 **Language / Idioma:** [🇪🇸 Español](README.md) | **🇬🇧 English (current)**

[![CI — ITV de Código](https://github.com/20Luisma/itv-calidad/actions/workflows/ci.yml/badge.svg)](https://github.com/20Luisma/itv-calidad/actions/workflows/ci.yml)
[![VS Code Marketplace](https://img.shields.io/badge/VS%20Code%20Marketplace-ITV%20de%20C%C3%B3digo-007ACC?logo=visualstudiocode)](https://marketplace.visualstudio.com/items?itemName=20luisma.itv-calidad-vscode)
[![Open VSX Registry](https://img.shields.io/badge/Open%20VSX-Antigravity%20%C2%B7%20Cursor%20%C2%B7%20Windsurf-A60EE5)](https://open-vsx.org/extension/20luisma/itv-calidad-vscode)
[![npm](https://img.shields.io/npm/v/itv-calidad?logo=npm&color=CB3837&label=npm)](https://www.npmjs.com/package/itv-calidad)
[![GitHub Marketplace](https://img.shields.io/badge/GitHub%20Marketplace-Action-2088FF?logo=githubactions&logoColor=white)](https://github.com/marketplace/actions/itv-code-gate-7-station-quality-security-audit)
[![skills.sh](https://img.shields.io/badge/skills.sh-Agent%20Skill-000000?logo=vercel&logoColor=white)](https://www.skills.sh/20luisma/itv-calidad/itv-pre-push-gate)
[![Glama MCP](https://img.shields.io/badge/Glama%20MCP-TDQS%20A-10B981)](https://glama.ai/mcp/servers/20Luisma/itv-calidad)
[![M8ven Score](https://m8ven.ai/badge/mcp/20luisma-itv-calidad-ksuhsn?v=c7fd12a82c8e9dddf091f2381441116a)](https://m8ven.ai/mcp/20luisma-itv-calidad-ksuhsn?s=readme)

### Try it right now in 1 line *(zero clone, zero accounts, 100% read-only)*

```bash
npx -y itv-calidad . --fast --lang en
```

Auto-detects your stack (**Node/TS, PHP, Python, .NET/C#, Go, Flutter/Dart, or Rust**) and checks **syntax, static types, tests, leaked secrets, dependency CVEs, WCAG accessibility, and code health** before you push. **Never modifies or deletes any file.**

- 🧩 **Prefer a visual sidebar in your IDE?** [Install on VS Code](https://marketplace.visualstudio.com/items?itemName=20luisma.itv-calidad-vscode) · [Install on Cursor / Windsurf / Antigravity](https://open-vsx.org/extension/20luisma/itv-calidad-vscode)
- 🤖 **Using AI agents (MCP) or GitHub Actions?** Add `npx -y itv-calidad --mcp` or `uses: 20Luisma/itv-calidad@v1.15.0`.

![Live demo of the ITV de Código VS Code sidebar extension (7 stations + traffic light + findings tree)](docs/assets/itv-vscode-demo.gif)

### Pick how you want to use it *(same 7-station engine)*

| If you want to… | Use this | Get started in 10 seconds |
|---|---|---|
| **Audit any folder immediately** | **CLI (`npx`)** | `npx -y itv-calidad . --fast --lang en` |
| **Visual traffic-light sidebar in your IDE** | **VS Code / Open VSX Extension** | [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=20luisma.itv-calidad-vscode) · [Open VSX](https://open-vsx.org/extension/20luisma/itv-calidad-vscode) |
| **Have your AI agent run it before pushing** | **MCP Server + MCP App** | `npx -y itv-calidad --mcp` ([setup guide](#option-1--interactive-mcp-app--mcp-server-antigravity-cursor-claude-code)) |
| **Block bad `git push` automatically** | **Portable `pre-push` hook (0 tokens)** | `npx -y itv-calidad --init-hook` |
| **Post sticky reports on Pull Requests** | **Official GitHub Action** | `uses: 20Luisma/itv-calidad@v1.15.0` |
| **Run isolated in a read-only container (`:ro`)** | **Docker Image (GHCR)** | `docker run --rm -v "$PWD":/repo:ro ghcr.io/20luisma/itv-calidad /repo --fast --lang en` |
| **Install as an Agent Skill (Claude · Codex · Gemini)** | **Agent Skill (`SKILL.md`)** | `npx skills add 20Luisma/itv-calidad` |

---

## What it actually does (and what it does NOT do)

### What it DOES (100% real, zero simulations)
- **Runs real tools** against your local repository (**Node.js/TypeScript, PHP, Python, .NET/C#, Go, Flutter/Dart, or Rust**, including mixed or manifest-free repos) preserving real exit codes (**zero false greens**).
- **Blocks `git push` (`exit code != 0`)** whenever any mandatory station fails (syntax, static types, tests/coverage, CVEs/secrets, E2E, or critical accessibility).
- **Honestly marks inapplicable stations as `OMITIDA` (Skipped)** (e.g., if Playwright is not installed), explaining how to add them if you want.
- **Reports diagnostic scope & confidence (`Full inspection`, `Partial inspection`, or `Static diagnostic only`):** never confuses *"0 failures in partial checks"* with *"production-ready"*, explicitly listing missing critical layers (types, tests, or E2E).
- **Generates a Security Due-Diligence Checklist** (based on OWASP ASVS Level 1 and GDPR Art. 32 technical controls) with timestamped **Markdown (`.md`), JSON (`.json`), and SARIF 2.1.0 (`.sarif`) evidence export**.
- **Optional EU Technical Compliance Profile (`--compliance eu`, off by default):** available across CLI, `itv.config.json`, GitHub Action, and via a synced checkbox in the **VS Code Extension, MCP App, and Local Web Dashboard**; adds non-blocking orientative warnings (`warn`) for third-party trackers without CMP (**GDPR / ePrivacy**), PII forms without privacy notice (**GDPR**), AI SDKs in web UIs without transparency notice (**EU AI Act**), and payment gateways without legal links (**LSSI-CE**), pairing **EAA** with Station 6 (WCAG 2.1 AA).
- **Local legal, license & PII checks (Station 4, Issue #36):** 100% local and offline, emitted as non-blocking warnings (`OBSERVACIONES`) by default (configurable via `legalChecks` in `itv.config.json`: `enabled`, `requireLegalFiles`, `failOnFindings`): checks for `LICENSE` and `SECURITY.md`, flags strong copyleft (`AGPL`/`GPL`) runtime dependencies in `package-lock.json` / `composer.lock` for permissive or proprietary projects, scans for accidental PII (Spanish DNI/NIE with modulo-23 checksum, non-reserved email addresses, and `+34` phone numbers), and checks for visible source attribution when official public datasets are consumed. *Technical due-diligence check only — does not constitute formal legal advice.*
- **Guided domain invariant audit (`--domain-brief` / MCP `prepare_domain_invariant_audit`, Issue #39):** generates a read-only, zero-API-key deterministic brief (prioritized `git diff` and domain files, 5 business-logic risk heuristics, detected native test runner, and `Input -> Expected -> Actual -> Determinism` template) so your IDE agent writes and runs reproducible adversarial regression tests without slowing down the `pre-push` hook.
- **Declarative data & business invariants engine (`itv.invariants.json` / MCP `audit_data_invariants`, Issue #41):** 100% local, offline, and backwards-compatible (zero overhead when `itv.invariants.json` is absent). Evaluates 6 rule families on local JSON/NDJSON (`foreign_key`, `sum_equals`/`expression` without `eval()`, `range`/`enum`, `unique`, `string_hygiene`, and median/MAD `group_outlier`), supports safe `customCommand` / `test:invariants` hooks, and separates blocking errors (`DESFAVORABLE`) from warnings (`OBSERVACIONES`).
- **Embedded interactive cockpit inside your IDE (MCP App & VS Code Extension):** dark-mode traffic light, animated station scan, jump-to-file/line findings tree, encrypted `SecretStorage` integrations panel, and one-click *"Fix with agent"* prompt.

### What it does NOT do (full transparency)
- **Complements GitHub Actions / CI — does not replace it:** acts as a **fast local pre-push barrier** (preventing leaked secrets, type errors, or CVEs from reaching Git), while cloud CI + Branch Protection remain recommended for teams and production deployments.
- **Does not replace** a professional penetration test, enterprise SAST (SonarQube / CodeQL / Semgrep), or formal security audit for critical/regulated systems.
- **Not legal advice:** the operational/contractual checklist block (DPA, encrypted backups, 72h breach response) is a technical best-practice guide based on OWASP/GDPR.
- **Run only on trusted repositories:** Stations 3 and 5 execute the project's test suites (`npm test`, `phpunit`, `pytest`, `cargo test`, Playwright). For Rust, Cargo can also run build scripts (`build.rs`) as early as Station 2. Isolate untrusted repositories in a container or VM.
- **Never installs or mutates dependencies in the target repo:** uses binaries already available on your machine or inside the target project's `node_modules`/`vendor`.
- **Cross-platform (macOS, Windows, Linux):** native folder picker in all 3 OSes (Finder on macOS, PowerShell dialog on Windows, `zenity`/`kdialog` on Linux), plus manual path input and CLI.

---

## Requirements

- **Node.js `>= 20`** (LTS recommended) and `npm`.
- Only the local tools for the stack you want to inspect:
  - **Node / TypeScript:** `npm`, project `tsc`, `vitest`/`jest`.
  - **PHP:** `php`, `composer`, `vendor/bin/phpstan`, `vendor/bin/phpunit`.
  - **Python:** `python3`, `pytest`, `mypy` or `ruff`, `pip-audit`.
  - **.NET / C#:** `dotnet` (`dotnet build`, `dotnet test`, `dotnet list package --vulnerable`).
  - **Go:** `go` (`go vet`, `go test -cover`), `govulncheck`.
  - **Flutter / Dart:** `dart` (`dart analyze`), `flutter test` / `dart test`.
  - **Rust / Cargo:** with a root `Cargo.toml`, Stations 1–3 run `cargo metadata`, `cargo clippy` (or `cargo check` if Clippy is missing), and `cargo test`. Cargo uses `--offline --locked` and a temporary build directory. Builds and tests require an up-to-date `Cargo.lock` and locally cached dependencies.
  - **Optional (live WCAG 2.1 AA on a local URL):** `npm install -g pa11y` (auto-detects local Chrome/Chromium/Brave on macOS/Windows/Linux).

---

## Quick Install

**Zero-clone (`npx`, recommended for CLI & MCP):**
```bash
# Inspect the current repository in fast mode
npx -y itv-calidad . --fast

# Install the portable pre-push hook in 1 command (0 AI tokens)
npx -y itv-calidad --init-hook

# Start the Stdio MCP Server (+ embedded MCP App)
npx -y itv-calidad --mcp
```

**In GitHub Actions (automated sticky PR summary comment):**
```yaml
- uses: 20Luisma/itv-calidad@v1.15.0
  with:
    min-coverage: '75'
    lang: 'en'
```

**From source (local clone):**
```bash
git clone https://github.com/20Luisma/itv-calidad.git
cd itv-calidad
npm install
npm run build
```

---

## Option 1 — Interactive MCP App & MCP Server (Antigravity, Cursor, Claude Code)

`itv-calidad` ships an official **Stdio MCP Server** with an **embedded MCP App UI** (`ui://itv-calidad/app.html` built on `@modelcontextprotocol/ext-apps`). In compatible hosts (Antigravity, Claude Desktop, VS Code), running `run_itv` renders the interactive cockpit directly inside chat and the side pane.

![Live demo of ITV de Código MCP App embedded in Antigravity](docs/assets/itv-mcp-demo.gif)

### 1. Register the MCP server in your IDE / Agent
- **Antigravity:** `~/.gemini/antigravity/mcp_config.json` *(restart Antigravity completely after editing to load the MCP App)*
- **Cursor:** `.cursor/mcp.json` or `~/.cursor/mcp.json`
- **Claude Desktop / Claude Code:** `claude_desktop_config.json` or:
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
        "SONAR_TOKEN": "(optional)",
        "SENTRY_AUTH_TOKEN": "(optional)",
        "SENTRY_ORG": "(optional)",
        "SENTRY_PROJECT": "(optional)",
        "GITHUB_TOKEN": "(optional)"
      }
    }
  }
}
```
*(If you prefer running from a local clone without `npx`, use `"command": "node"` and `"args": ["/absolute/path/to/itv-calidad/dist/interfaces/mcp/server.js"]`. The `"env"` block is 100% optional: omit it to run completely offline with zero accounts.)*

### 2. Automatic pre-push rule for `GEMINI.md` / `AGENTS.md` / `CLAUDE.md`

Paste this rule into your global `~/.gemini/GEMINI.md` or project `AGENTS.md` / `CLAUDE.md` so your AI agent runs the gate **automatically before every `git push`, tag, or deploy**:

```markdown
## Automatic ITV Quality Gate (Pre-Push / Pre-Deploy)
Before any `git push` to `main`, stable tag creation, or production deployment:
1. Call the MCP tool `itv-calidad` → `run_itv` passing the absolute project path (`repoPath`).
   *(CLI fallback only if MCP is unavailable: `cd /absolute/path/to/itv-calidad && npm run itv -- <repo_path> --fast`)*.
2. **DESFAVORABLE (Stations 1–4: syntax, types, tests/coverage, security/secrets/CVEs):** BLOCKS push/deploy. Fix all findings and re-verify before proceeding.
3. **OBSERVACIONES (Stations 5–7: E2E, WCAG, code health/observability):** report a 1-line summary and ask whether to polish before closing the release.
```

### 3. Exposed MCP Tools
| Tool | Description |
|---|---|
| `run_itv` | Runs all 7 stations on `repoPath`, renders the embedded MCP App cockpit (`ui://itv-calidad/app.html`) with an optional **EU Compliance** toggle, and returns structured JSON or Markdown (`minCoverage`, `targetUrl`, and `compliance: ["eu"]` optional). |
| `get_security_checklist` | Runs Station 4 and returns the OWASP ASVS Level 1 / GDPR Art. 32 due-diligence checklist. |
| `list_itv_stations` | Lists all 7 stations and their technical scope without executing commands. |
| `prepare_domain_invariant_audit` | Generates a read-only deterministic domain invariant audit brief (0 API keys) with prioritized files, detected native test runner, and adversarial test proposals (`es`/`en`). |
| `audit_domain_invariants` *(MCP Prompt)* | Guides the agent step by step to write and run deterministic adversarial tests in the native test runner and report only reproduced failures (`Input -> Expected -> Actual -> Determinism`). |
| `audit_data_invariants` | Evaluates declarative rules from `itv.invariants.json` on local JSON/NDJSON files (and optional `test:invariants` / `customCommand`) in read-only mode with 0 API keys. |
| `itv-pre-push-gate` *(MCP Prompt + Resource)* | Serves the official `SKILL.md` workflow directly from the MCP server (`skill://itv-calidad/itv-pre-push-gate/SKILL.md` and `/itv-calidad:itv-pre-push-gate` prompt in Claude Code, VS Code, Cursor, and Antigravity). |

---

## Option 2 — Local Web Dashboard (Slow-Motion SSE)

```bash
npm run start
# Open in browser: http://127.0.0.1:4173
```

---

## Option 3 — CLI Mode (Terminal / `pre-push` Hook)

```bash
npm run itv -- .
npm run itv -- /path/to/your/project --fast
npm run itv -- /path/to/your/project --min-coverage 80 --url http://127.0.0.1:3000
npm run itv -- /path/to/your/project --markdown > itv-evidence.md
npm run itv -- /path/to/your/project --json > itv-evidence.json
npm run itv -- /path/to/your/project --sarif > itv-evidence.sarif

# (Optional) Enable opt-in EU technical compliance profile (GDPR · EU AI Act · LSSI-CE · EAA) — off by default
npm run itv -- /path/to/your/project --fast --compliance eu

# (Optional) Generate a read-only domain invariant audit brief (0 API keys)
npm run itv -- /path/to/your/project --domain-brief --lang en
npm run itv -- /path/to/your/project --domain-brief --json --diff-base main --lang en

# (Optional) Validate declarative local data invariants (itv.invariants.json)
npm run itv -- /path/to/your/project --invariants --lang en
npm run itv -- /path/to/your/project --invariants --json --lang en
```

The `--json` report includes `"schemaVersion": "1.0.0"`. To block CI when a station skips a check because no test suite is configured, add this policy to `itv.config.json` or `.itvrc.json`.

```json
{
  "failOnSkipReasons": ["NO_SUITE_CONFIGURED"]
}
```

Separately, if you need to suppress a specific justified observation in Station 4 or 6, you can declare `ruleExceptions` after verifying the justification actually holds in code:

```json
{
  "ruleExceptions": [
    {
      "ruleId": "api-no-rate-limit",
      "file": "src/interfaces/web/httpApp.ts",
      "reason": "Local HTTP server bound exclusively to 127.0.0.1."
    }
  ]
}
```

Only matching skips block the push (exit code `1`). The report lists them in `blockingSkips` with their station IDs and reason codes. They still count as skipped. An empty or omitted list preserves the default behavior. Unknown codes are ignored. With `--sarif`, the policy message goes to stderr and stdout remains valid SARIF.

**CLI exit codes:**
- `0` → `APTO` or `APTO_CON_OBSERVACIONES` (safe to push).
- `1` → `DESFAVORABLE` (blocking failure detected).
- `2` → Invocation error (e.g. invalid path).

---

## Option 4 — Sidebar IDE Extension (VS Code Marketplace & `.vsix` for Antigravity / Cursor / Windsurf)

Install the native sidebar extension with a dedicated shield icon in the Activity Bar, live traffic light cockpit, clickable 7-station tree with jump-to-file/line, encrypted `SecretStorage` integrations panel, and status bar badge:

- **1-click install from Visual Studio Code Marketplace (VS Code):**
  👉 **[Install ITV de Código on VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=20luisma.itv-calidad-vscode)**
- **1-click install from Open VSX Registry (Antigravity, Cursor, Windsurf, VSCodium):**
  👉 **[Install ITV de Código on Open VSX Registry](https://open-vsx.org/extension/20luisma/itv-calidad-vscode)**
- **Via VS Code CLI:**
  ```bash
  code --install-extension 20luisma.itv-calidad-vscode
  ```
- **Build & install local `.vsix` (Antigravity, Cursor, Windsurf, VS Code):**
  ```bash
  npm run build:vscode
  # Outputs: dist/itv-calidad-vscode-1.15.0.vsix
  ```
  Then in your IDE: `Cmd/Ctrl + Shift + P` → **Install from VSIX…** → select `dist/itv-calidad-vscode-1.15.0.vsix`.

---

## The 7 Inspection Stations

| # | Station | What it checks | Tools executed |
|---|---|---|---|
| **1** | **Syntax & Config** | Code parses cleanly and project manifests are valid | `JSON.parse(package.json)`, `npm run lint` / `node --check`, `composer validate --strict`, `php -l`, `python3 -m py_compile` |
| **2** | **Static Type Analysis** | Type bugs, null safety, and broken contracts before runtime | `tsc --noEmit`, `vendor/bin/phpstan analyse`, `mypy .` / `ruff check .` |
| **3** | **Tests & Coverage** | Automated local test suite + configurable coverage gate (default `75%`) | `npm run test:coverage` / `npm test`, `vendor/bin/phpunit`, `pytest -q` |
| **4** | **Security, CVEs & Due Diligence** | Dependency CVEs + secrets, `X-Forwarded-For[0]`, tracked public IPv4s (`git ls-files`), tracked `MEMORY.md`, `DEPLOY_USER=root`, WHATWG Fetch bad ports in Node, static healthchecks, APIs without rate limit, `eval()`/`shell: true`, OWASP/GDPR checklist, legal files, `AGPL`/`GPL` licenses, PII, and dataset attribution | `npm audit`, `composer audit`, `pip-audit` + built-in local scanners (`legalChecks` & `ruleExceptions` in `itv.config.json`) |
| **5** | **Browser E2E Tests** | Real user flows and negative paths if the repo includes E2E tests | `npm run test:e2e`, `npm run e2e`, or `playwright test` |
| **6** | **Accessibility & UI Quality** | WCAG 2.1 AA compliance and UI resilience across views/scripts or live URL | `npm run test:a11y`, `pa11y --standard WCAG2AA <url>` + static scanner (`lang`, `alt`, `label`, `button`, `a`, headings, unprotected `localStorage`, `aria-modal` without focus trap) |
| **7** | **Code Health & Observability** | Local static analysis (large files, cyclomatic complexity, DRY duplicates, `debugger`/`var_dump`, Sentry/log checks) + **optional live SonarCloud, Sentry & GitHub Security connectors** | Local scanner (0 accounts) + optional API integration via `.env` / `SecretStorage` |

---

## Architecture & Self-Inspection

This repository follows lightweight Clean Architecture, strict HTML/CSS/JS separation (strict CSP with no unsafe inline logic), and passes its own **7/7 APTO** inspection:

```mermaid
flowchart LR
  subgraph Interfaces["Interfaces (shared core)"]
    CLI["CLI / pre-push Hook"]
    MCP["MCP Server + MCP App"]
    EXT["VS Code / Open VSX Extension"]
    WEB["Local Web Dashboard (SSE)"]
    CI["GitHub Action / Docker (:ro)"]
  end

  APP["Application (DetectRepoStack · RunItvInspection)"]
  DOM["Pure Domain (types · catalog · report)"]
  INF["Infrastructure (SafeCommandExecutor · 7 Stations · Scanners)"]
  OUT["Outputs (Markdown · JSON + skipReasonCode · SARIF 2.1.0)"]

  CLI --> APP
  MCP --> APP
  EXT --> APP
  WEB --> APP
  CI --> APP
  APP --> DOM
  APP --> INF
  INF --> OUT
```

**Key engineering decisions:**
- **Safe read-only execution:** `SafeCommandExecutor` invokes processes via `spawn` with `shell: false`, array arguments, strict timeouts, and `AbortSignal`; never modifies files in the target repository.
- **Low false-positive heuristics:** real modulo-23 checksum validation for Spanish DNI/NIE identifiers, reserved-domain exclusions (`@example.com`, `@test.local`), and dual-permissive/`devDependencies` exemptions when checking `AGPL`/`GPL` conflicts.
- **Dual local + CI gate:** the portable `pre-push` hook provides instant local feedback before pushing, while the official GitHub Action (with **SARIF 2.1.0** export and stable `skipReasonCode` enums) enforces the same 7 stations in CI where `--no-verify` cannot bypass them.

- `src/domain/` — Pure types, station catalog, and verdict calculation (zero Node/HTTP dependencies).
- `src/application/` — `DetectRepoStack`, `RunItvInspection`, and `ExportReportMarkdown`.
- `src/infrastructure/` — `SafeCommandExecutor` (`spawn` with `shell: false` and timeouts), `RepoFileWalker`, scanners, optional API clients, and the 7 stations.
- `src/interfaces/` — CLI (`cli/`), HTTP/SSE Web Dashboard (`web/` + `public/`), and Stdio MCP Server + MCP App (`mcp/`).
- `extensions/vscode-itv/` — Native VS Code / Open VSX sidebar extension reusing the same core engine.

```bash
npm run typecheck       # TypeScript strict (0 errors)
npm run test:coverage   # Isolated Vitest suite + coverage gate (>75%)
npm run audit:deps      # npm audit (0 CVEs)
npm run itv -- . --fast # 7/7 self-inspection
```

## Technical Documentation
- [AGENTS.md](AGENTS.md) — Engineering protocol and project contracts.
- [SECURITY.md](SECURITY.md) — Safe execution policy and threat model for trusted repositories.
- [docs/adr/ADR-004-estacion-4-cumplimiento-legal-licencias-pii.md](docs/adr/ADR-004-estacion-4-cumplimiento-legal-licencias-pii.md) — Station 4: Local legal, license, PII, and dataset attribution checks.
- [docs/adr/ADR-005-auditoria-guiada-invariantes-dominio.md](docs/adr/ADR-005-auditoria-guiada-invariantes-dominio.md) — Guided domain invariant audit brief and adversarial regression testing (0 API keys).
- [docs/adr/ADR-006-motor-declarativo-invariantes-datos.md](docs/adr/ADR-006-motor-declarativo-invariantes-datos.md) — Declarative data & business invariants engine (`itv.invariants.json`).
- [docs/adr/ADR-007-endurecimiento-estacion4-estacion6-excepciones.md](docs/adr/ADR-007-endurecimiento-estacion4-estacion6-excepciones.md) — Deterministic Station 4 & 6 hardening rules and justified `ruleExceptions`.

---

## Technical Audits & Custom Team Quality Gates

`itv-calidad` is **100% open-source (MIT) and free**. If your team needs a pre-launch code audit, a prioritized remediation roadmap, or custom rules and CI quality gates (`Node/TS`, `PHP`, `Flutter`), feel free to reach out at [martinpallante@gmail.com](mailto:martinpallante@gmail.com).
