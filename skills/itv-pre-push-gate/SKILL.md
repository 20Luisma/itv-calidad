---
name: itv-pre-push-gate
description: >-
  Runs a 100% local, read-only 7-station pre-push quality and security gate
  (syntax, static types, test coverage, dependency CVEs, leaked secrets, OWASP
  checklist, E2E, WCAG/Flutter accessibility, and code health) on Node/TS, PHP,
  Python, .NET, Go, or Flutter repositories. Use before git push, opening pull
  requests, tagging releases, or auditing a repository for security, SARIF, and
  code quality.
license: MIT
compatibility: Works with Claude Code, OpenAI Codex, Antigravity/Gemini, Cursor, and Windsurf (requires Node.js >= 20 or Docker).
metadata:
  author: 20Luisma
  repository: https://github.com/20Luisma/itv-calidad
---

# ITV Pre-Push Quality & Security Gate (`itv-calidad`)

Run a deterministic, zero-account, read-only 7-station audit before pushing code, opening a Pull Request, or cutting a release.

## When to Trigger

Apply this skill before:
- Running `git push` to `main` or opening a Pull Request.
- Creating a release tag or deploying to production.
- Auditing a repository for CVEs, leaked secrets, static types, test coverage, or accessibility.

## Step-by-Step Workflow

### 1. Run the 7-Station Gate

If the `itv-calidad` MCP server is connected, invoke `run_itv` on the repository root. Otherwise run the CLI directly:

```bash
npx -y itv-calidad . --fast --lang en
```

*(Use `--lang es` for Spanish output, or run isolated in Docker with `docker run --rm -v "$PWD":/repo:ro ghcr.io/20luisma/itv-calidad /repo --fast --lang en`.)*

### 2. Enforce the Verdict (Zero False Greens)

- **FAIL / DESFAVORABLE (`exit code != 0`):** **Block the push.** Inspect the failing station (syntax, static types, tests/coverage, CVEs, or hardcoded secrets), fix the root cause, and re-run the gate until all mandatory stations pass.
- **PASS WITH WARNINGS / OBSERVACIONES:** Summarize warnings in one line and ask the user whether to polish them before merging or releasing.
- **PASS / APTO:** Proceed with `git push` or PR creation.

### 3. Optional Evidence & Automation Outputs

- **Markdown evidence report:** `npx -y itv-calidad . --fast --markdown > itv-report.md`
- **SARIF 2.1.0 (GitHub Code Scanning):** `npx -y itv-calidad . --sarif > itv.sarif`
- **Install portable `pre-push` hook (0 AI tokens):** `npx -y itv-calidad --init-hook`
- **Per-repository config:** customize `minCoverage`, `commandTimeoutMs`, `targetUrl`, `lang`, or `skipStations` via `itv.config.json` (or `.itvrc.json`).

## Strict Rules

- Never silence non-zero exit codes or bypass blocking security/test failures.
- Run only on trusted repositories (Stations 3 and 5 execute the target repository's test scripts); use the `:ro` Docker image when extra isolation is required.
- Never commit secrets, local machine paths, or unrequested files into third-party repositories.
