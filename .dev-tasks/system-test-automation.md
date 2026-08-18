# System test automation

## Task

- Outcome: audit traceability against the 62-scenario catalog, establish `/tests/`
  as the home for cross-package tests, automate the highest-risk missing checks,
  and run the resulting system.
- Invariants: secrets never enter test reports; every suite uses isolated temporary
  paths and bounded waits; existing package-local unit tests remain fast and colocated;
  historical Go-era reports are not counted as TypeScript evidence.
- In scope: versioned scenario coverage manifest, manifest contract test, Vault
  protocol/status integration tests, persisted restart/audit tests, root system-test
  command, and fixes for defects exposed by those tests.
- Out of scope for this increment: moving package-local unit tests, pretending all
  62 scenarios are automated, full Playwright browser matrix, power-loss lab,
  cross-OS CI, and fixtures from an unavailable released Go artifact.
- Validation: clean build, all workspace tests, new `/tests/` suites, shell process
  smoke, generated-schema check, formatting check, and exact manifest/catalog parity.

## Decisions

| Decision               | Options                                               | Choice                                                                        | Rationale                                                                                           |
| ---------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Test location          | Move every test / centralize only cross-package tests | Keep unit tests beside code; centralize contract/integration/E2E in `/tests/` | Preserves the pyramid and package-level feedback while giving system evidence one discoverable home |
| First automation slice | Attempt all 62 / risk-first                           | Risk-first: traceability + protocol auth/status + persistence/restart/audit   | Closes known P0/P1 uncertainty with a small framework footprint                                     |
| Framework              | Add multiple frameworks / reuse Vitest and shell      | Reuse Vitest for contract/integration and shell for production-process smoke  | Avoids framework complexity; Playwright is deferred until real-browser automation starts            |
| Product fixes          | Keep red tests / fix in-scope defects                 | Fix only defects directly demonstrated by the new normative tests             | Produces usable evidence without broad adjacent refactoring                                         |
| Scenario status        | Infer coverage from filenames / explicit manifest     | Explicit versioned manifest with `covered`, `partial`, or `missing`           | Prevents the existence of a test file from being mistaken for complete AC coverage                  |

## Actual Decisions

| Reason for Revision                                                           | Before                                  | After                                                                                | Scope Impact                                                                                                           |
| ----------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Traceability audit left only real-browser scenarios without direct automation | Defer Playwright and the Browser matrix | Add two focused real-Chromium Browser/Admin-MCP parity and network-boundary canaries | Added one test dependency, a disposable static server, and two E2E tests; the full browser matrix remains out of scope |
| Production-process tests exposed ambiguous ownership and actor/route behavior | Treat current runtime behavior as evidence | Add fail-closed storage leases and align authenticated actor/route mismatch with normative `404` behavior | Touched Vault runtime, OpenAPI, and normative storage spec only where new tests demonstrated a defect |
| The audit found contract drift could bypass scenario-level tests | Limit the slice to scenario traceability | Add strict OpenAPI/runtime status contracts and a deterministic crypto/state mutation corpus | Added five focused cross-package tests without introducing another test framework |
| A green local suite did not make the new system checks enforceable | Leave CI outside the increment | Commit one Linux/Chromium CI job for clean install, formatting, generated drift, dependency audit, and `npm test` | Added a single workflow; cross-OS and release matrices remain explicitly out of scope |
| Failure diagnostics could serialize one-time credentials or retain process fixtures | Rely on default framework diagnostics and sequential cleanup | Disable browser traces/screenshots/video, remove Playwright output, use value-free leakage assertions, and settle bounded process cleanup before rethrowing | Added small security/cleanup helpers; failures retain status context but never echo the sensitive value |
| Swagger guidance contradicted the disabled interactive-submit configuration | Treat the missing button as sufficient evidence | State explicitly that interactive submission is disabled and verify operation inputs, success schemas, internal references, and required protocol explanations | Strengthened `DOC-01` without adding another suite or dependency |
| The generated-schema check mutated the checkout and compared against `HEAD` | Keep a CI-only Git diff oracle | Use openapi-typescript's built-in `--check` mode | The same command now works in CI and a dirty local rewrite without false drift or repository writes |
