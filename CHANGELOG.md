# Changelog

All notable changes to **ITV Code Gate (`itv-calidad`)** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Multi-stage non-root `Dockerfile` (`node:22-alpine`, `USER node`, `:ro` mount safe) and `.dockerignore` (#14, #15).
- Automated multi-arch (`linux/amd64`, `linux/arm64`) publishing to GitHub Container Registry (`ghcr.io/20luisma/itv-calidad`) (#16).
- Didactic `warn` detection in Station 3 (`TestsCoverageStation`) and Station 5 (`E2eBrowserStation`) for read-only Docker (`EROFS`) and cross-OS native binary mismatches (#17).
- Open-source governance files: `CHANGELOG.md`, GitHub Issue Forms, and Pull Request template (#18).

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
