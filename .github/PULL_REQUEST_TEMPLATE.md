## Summary

<!-- Describe what this PR changes and why. Link the issue with "Closes #N" if applicable. -->

Closes #

## Type of change

- [ ] Bug fix (`fix:`)
- [ ] New feature (`feat:`)
- [ ] Refactor / cleanup (`refactor:`)
- [ ] Documentation / governance (`docs:`)

## Verification checklist

- [ ] `npm run typecheck` passes with 0 errors
- [ ] `npm run test:coverage` passes (`>= 75%` coverage gate)
- [ ] `npm run audit:deps` reports 0 vulnerabilities
- [ ] `npm run itv -- . --fast` passes **7/7 APTO**
- [ ] No secrets, hardcoded tokens, or local machine paths included
- [ ] Changes stay read-only on inspected repositories and preserve real exit codes (zero false greens)
