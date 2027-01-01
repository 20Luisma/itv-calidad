# Changelog

All notable changes to **ITV Code Gate (`itv-calidad`)** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.15.1] - 2027-01-01

### Security
- **Accurate MCP tool safety annotations & isolated `get_security_checklist`:** (#49)
  - Updated `run_itv` and `audit_data_invariants` in `src/interfaces/mcp/server.ts` to declare `readOnlyHint: false`, `destructiveHint: true`, `idempotentHint: false`, and `openWorldHint: true` so MCP clients (e.g., Codex CLI, VS Code Copilot, Goose) prompt before executing target repository test/E2E suites or `test:invariants` / `customCommand`. Thanks to **Nadav Alkaslassy** for privately reporting the `run_itv` annotation issue.
  - Isolated `get_security_checklist` to run **Station 4 (`SecurityCvesStation`) only** without running target test suites or `itv.invariants.json` (`includeDataInvariants: false`), and marked `openWorldHint: true` to reflect external package audit lookups.
  - Replaced global count assertions in `tests/mcp-handlers.test.ts` with exact per-tool annotation verification and added a regression test confirming Station 4 isolation.

### Fixed
- **Environment template rule & dependency update:** (#48) Extended `DEPLOY_USER=root` detection in Station 4 to `.env*.example`, untracked local memory files, and updated `hono` to clear dependency advisories.

## [1.15.0] - 2026-12-29

### Added
- **Deterministic Hardening Rules in Stations 4 & 6 and Auditable `ruleExceptions` (`ADR-007`):** (#43, #44, #45, #46) Four modular, 100% local, read-only scanners covering recurring production security, infrastructure, and UI resilience risks:
  - **Station 4 — `TrackedPublicIpScanner.ts`:** detects public IPv4 addresses in `git ls-files -z` (supporting Unicode/spaced paths, URLs with `http://`/`https://`, and bounded batches up to 5,000 files with explicit `public-ipv4-scan-truncated` warning) as blocking `error` (`public-ipv4-tracked`), while excluding reserved/RFC/documentation ranges, lockfiles, and 4-digit version strings; also warns on tracked `MEMORY.md` / `memory_backups/` (`tracked-memory-files`).
  - **Station 4 — `HttpSecurityScanner.ts`:** flags spoofable first-hop extraction of `X-Forwarded-For` (`xff-first-hop`, blocking `error`; supports 2-arg PHP `explode()` and same-statement safe-hop verification), static healthchecks returning fixed `ok` (`static-healthcheck`, `warn`, bounded handler inspection), and HTTP APIs without visible rate limiting (`api-no-rate-limit`, `warn`, including cross-file checks).
  - **Station 4 — `InfraRuntimeScanner.ts`:** flags `DEPLOY_USER` defaulting to `root` (`deploy-user-root`, `warn`) and WHATWG Fetch bad ports (e.g., `4190`) on Node.js `fetch()` calls while distinguishing `node:http` (`http.get`/`request`) per call (`whatwg-bad-port`, `warn`).
  - **Station 6 — `UiResilienceScanner.ts`:** strips comments/strings and scans with balanced `try { ... } catch` blocks (including Allman style and `try/finally` without `catch`) for unprotected `localStorage` access (`unsafe-local-storage`, `warn`) and `aria-modal="true"` dialogs without focus trap (`aria-modal-no-focus-trap`, `warn`). Reports `applicableUiFilesScanned` even when zero findings occur.
  - **Justified Exceptions (`ruleExceptions` in `itv.config.json`):** requires explicit `ruleId` and `reason` (with strict validation of optional `file` scope — rejecting empty strings or arrays so malformed config never widens to repo-wide suppression).

## [1.14.0] - 2026-12-27

### Added
- **Declarative Data & Business Invariants Engine (`itv.invariants.json` + MCP `audit_data_invariants`, `ADR-006`):** (#41, #42) 100% local, offline, read-only, zero-API-key engine that validates real business data contracts on local JSON (`recordsPath`) and NDJSON files without affecting repositories that do not define `itv.invariants.json`:
  - **6 agnostic rule families (zero `eval()` / `new Function()`):** `foreign_key`, `sum_equals` / safe recursive-descent `expression` parser (`src/domain/safeExpression.ts`), `range` / `enum`, `unique`, `string_hygiene` (double spaces, `%%`, `undefined`, `NaN`, `[object Object]`, `\uFFFD`), and median/MAD `group_outlier` (with safe `MAD === 0` handling).
  - **Explicit severity separation:** `severity: "error"` blocks push (`DESFAVORABLE`) while `severity: "warn"` reports non-blocking warnings (`APTO_CON_OBSERVACIONES`, default for `group_outlier`).
  - **Safe multi-stack escape hatch:** optional `customCommand` (rejects shell metacharacters, executed via `spawn` with `shell: false`) and auto-detection of `test:invariants` scripts.
  - **Full ecosystem integration:** automatic execution in `run_itv` when `itv.invariants.json` exists, Markdown/JSON/SARIF 2.1.0 (`itv/data-invariants/...`) reporting, MCP tool `audit_data_invariants` (`readOnlyHint: true`), CLI `--invariants` / `--invariants-config`, and draft suggestion bridge in `prepare_domain_invariant_audit` (`SuggestDataInvariantsDraft.ts`).

## [1.12.0] - 2026-12-26

### Added
- **Guided Read-Only Domain Invariant Audit (`0 API keys`, `ADR-005`):** (#39, #40) Adds a decoupled, 100% deterministic read-only audit brief that delegates adversarial regression testing to the user's IDE agent via MCP without touching or slowing down the 7-station `pre-push` gate:
  - **Pure domain & templates:** `src/domain/domainAudit.ts` (`schemaVersion: "1.0.0"`, `readOnly: true`) and `src/domain/domainAuditTemplates.ts` (`Input -> Expected -> Actual -> Determinism` / `Entrada -> Esperado -> Obtenido -> Determinismo`).
  - **Deterministic risk classifier:** `src/infrastructure/scanners/DomainRiskClassifier.ts` covering 5 business-logic risk categories (`geospatial-proximity`, `aggregation-double-count`, `rounding-division-dates`, `authorization-idor`, `null-error-handling`), including automatic 3-point overlap double-counting synthetic proposals (e.g., 18 m radius → 15 m / 15 m / 20 m) and false-positive filtering for imports, comments, `path.join`, and normal TypeScript null unions.
  - **Multi-stack context & runner detection:** `src/application/PrepareDomainAuditBrief.ts` (prioritizes `git diff --name-only` with validated `diffBase`, domain directories, and read limits) and `src/application/DetectTestRunner.ts` (Vitest, Jest, Node Test Runner, pytest, PHPUnit, `go test`, Flutter/Dart Test, `dotnet test`).
  - **MCP & CLI interfaces:** read-only MCP tool `prepare_domain_invariant_audit` (`readOnlyHint: true`), guided MCP prompt `audit_domain_invariants`, and CLI `--domain-brief` (aliases `--logic-brief` and `audit-brief <path>`) with `--json`, `--markdown`, `--lang es|en`, and `--diff-base <ref>`.

## [1.11.0] - 2026-12-21

### Added
- **Versioned JSON Reports & Skip-Reason Blocking Policy (`schemaVersion: "1.0.0"`, `failOnSkipReasons`):** Contributed by **@tondad80-dev** (#34, #38). Adds `"schemaVersion": "1.0.0"` to `InspectionReport` (`--json`), introduces `SKIP_REASON_CODES` as single source of truth, and supports `failOnSkipReasons` in `itv.config.json` / `.itvrc.json` to block CI (`DESFAVORABLE`, exit code `1`) with explicit `blockingSkips` across JSON, MCP `structuredContent`, Markdown, and CLI (emitting policy messages to `stderr` in `--sarif` mode to preserve pure SARIF 2.1.0 stdout), without inflating `summary.failed` or `evaluatedStations`.
- **Mermaid Architecture Diagrams:** Added live Mermaid architecture diagrams and key engineering highlights to `README.md` and `README.en.md`.

## [1.10.0] - 2026-12-20

### Added
- **Local Legal, License, PII & Dataset Attribution Checks (Station 4, `ADR-004`):** 100% offline checks emitted as non-blocking warnings (`OBSERVACIONES`) by default and configurable via `legalChecks` in `itv.config.json` (`enabled`, `requireLegalFiles`, `failOnFindings`) (#36, #37):
  - `LicenseCompatibilityScanner.ts`: verifies `LICENSE` (skipping explicitly private/proprietary repos) and `SECURITY.md`, and flags strong copyleft (`AGPL`/`GPL`) runtime dependencies in `package-lock.json` and `composer.lock` for permissive or proprietary projects (ignoring `LGPL`, dual permissive licenses, and `devDependencies`).
  - `LegalPiiScanner.ts`: scans code and fixtures for Spanish DNI/NIE (real modulo-23 checksum), real email addresses outside reserved domains, and `+34` personal phone numbers, plus visible source attribution reminders when official public datasets are consumed.
- **Stable CI `skipReasonCode` Enum:** `StationResult` JSON and MCP `structuredContent.stations` now emit a machine-readable `skipReasonCode` (`CONFIG_SKIPPED`, `NOT_APPLICABLE_STACK`, `NO_SUITE_CONFIGURED`, `TOOL_NOT_FOUND`, `READ_ONLY_FS`, `OFFLINE_OR_NO_LOCKFILE`) strictly when `status === 'skipped'` (#32, #33).

### Fixed
- **Strict neutral Spanish wording:** Removed residual regionalisms across Station 4 and `SecurityChecklistScanner` recommendations (#36, #37).

## [1.9.0] - 2026-12-14

### Added
- **Skill over MCP (`itv-pre-push-gate`):** The MCP server now exposes `skills/itv-pre-push-gate/SKILL.md` natively as both a read-only MCP Resource (`skill://itv-calidad/itv-pre-push-gate/SKILL.md`) and a slash-invocable MCP Prompt (`itv-pre-push-gate`, with optional `repoPath` and `compliance: "eu"` arguments), and packages `skills/` directly in npm (#30).
- **Synced EU Compliance UI Toggle:** Optional `EU Compliance (GDPR · AI Act · LSSI)` checkbox synced across the VS Code / Open VSX sidebar extension, embedded MCP App, and local Web Dashboard (#29).

## [1.8.0] - 2026-12-06

### Added
- **Opt-In EU Technical Compliance Profile (`--compliance eu`):** Disabled by default (zero noise for projects outside the EU). Activatable via CLI (`--compliance eu`), `itv.config.json` (`"compliance": ["eu"]`), MCP (`run_itv`), Web SSE (`/api/inspect/stream?compliance=eu`), and GitHub Action (`compliance: 'eu'`).
- **`EuComplianceScanner.ts` (read-only, orientative `warn` only):** Static code checks for GDPR/ePrivacy third-party trackers without CMP, GDPR PII forms without privacy/consent notice, EU AI Act transparency notices when AI SDKs are used in web UIs, and LSSI-CE legal links alongside payment gateways (plus EAA via Station 6 WCAG 2.1 AA) (#27).

## [1.7.0] - 2026-11-28

### Added
- **SARIF 2.1.0 Export (`--sarif`):** Standard GitHub Code Scanning output (`ExportReportSarif.ts`, CLI `--sarif`, and optional `sarif-file`/`sarif-path` in `action.yml`) (#20, #21).
- **Declarative Repository Config (`itv.config.json` / `.itvrc.json`):** Per-repository thresholds (`minCoverage`, `commandTimeoutMs`, `targetUrl`, `lang`, `skipStations`) with CLI override precedence (#22, #23).
- **Multi-Arch Docker Image (`ghcr.io/20luisma/itv-calidad`):** Multi-stage non-root `Dockerfile` (`node:22-alpine`, `USER node`, `:ro` mount safe), `.dockerignore`, and automated `linux/amd64` + `linux/arm64` publishing to GitHub Container Registry (#14, #15, #16).
- **Container `:ro` Environment Resilience:** Didactic `warn` detection in Station 3 (`TestsCoverageStation`) and Station 5 (`E2eBrowserStation`) for read-only Docker (`EROFS`) and cross-OS native binary mismatches (#17).
- **Open-Source Governance:** `CHANGELOG.md`, GitHub Issue Forms (`bug_report.yml`, `feature_request.yml`), and `PULL_REQUEST_TEMPLATE.md` (#18, #19).

## [1.6.2] - 2026-11-28

### Added
- **Flutter/Dart Station 4:** Native detection of `pub` dependency manager and versioned `pubspec.lock` in `SecurityCvesStation` and `SecurityChecklistScanner` (#10, #12).
- **Flutter/Dart Station 5 & 6:** Mobile-contextualized `integration_test` recommendation in Station 5 and static Dart accessibility scanner (`StaticFlutterA11yScanner.ts`) checking `IconButton` without `tooltip`, `Image` without `semanticLabel`, and `GestureDetector`/`InkWell` without `Semantics` in `lib/` (#11, #13).
- Simplified bilingual hero section in `README.md` and `README.en.md` with immediate 1-line `npx` quickstart.

## [1.6.1] - 2026-11-28

### Fixed
- Shortened `action.yml` description below 125 characters for GitHub Actions Marketplace compliance with regression test.

## [1.6.0] - 2026-11-28

### Added
- **Native EN/ES i18n (`--lang en|es`):** Full English and Spanish output across CLI, Markdown evidence reports, MCP `run_itv`, and VS Code extension (#1, #5).
- **Official Composite GitHub Action (`action.yml`):** `$GITHUB_STEP_SUMMARY`, sticky PR comments (`<!-- itv-calidad-pr-comment -->`), and strict blocking exit codes (#2, #6).
- **Go & Flutter/Dart native support:** Station 1–4 & 7 support for `go.mod` (`go vet`, `go test -cover`, `govulncheck`) and `pubspec.yaml` (`dart analyze`, `flutter test`/`dart test`) (#3, #7).
- **Automated Release Pipeline (`.github/workflows/release.yml`):** Tag-triggered strict gates, `.vsix` build, and GitHub Release creation (#4, #8, #9).

## [1.5.1] - 2026-11-28

### Added
- Native `.NET / C#` support (`*.sln`/`*.csproj`, `dotnet build`, `dotnet test` + Coverlet coverage, `dotnet list package --vulnerable --include-transitive`).
- Portable `--init-hook` CLI command to install `.githooks/pre-push` and configure `core.hooksPath`.
- Direct `--mcp` flag (`npx -y itv-calidad --mcp`) for zero-install MCP Server + MCP App startup.

## [1.3.0] - 2026-11-24

### Added
- **VS Code & Open VSX Sidebar Extension (`20luisma.itv-calidad-vscode`):** Interactive 7-station cockpit Webview (CSP nonce), findings TreeView with file/line navigation, and encrypted `SecretStorage` integrations modal.
- **Interactive MCP App (`ui://itv-calidad/app.html`) & Stdio MCP Server** with official MCP tool annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`).
- **InspectionScope KPI** (`full`, `partial`, `diagnostic-only`) and bilingual `SECURITY.md` threat model.
- **7-Station Clean Architecture Core:** Syntax/Config, Static Types, Tests & Coverage Gate, Security/CVEs/OWASP Checklist, Playwright E2E, WCAG 2.1 AA Accessibility, and Technical Debt/Observability (Sonar/Sentry/GitHub).
