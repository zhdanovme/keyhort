# Keyhort cross-package tests

`/tests/` is the single home for tests that cross a package or deployable boundary:

- `contract/` checks versioned public contracts and traceability;
- `integration/` starts real production processes and combines HTTP, crypto, files,
  stdio, or child processes;
- `e2e/` drives production browser artifacts through real Chromium;
- `helpers/` owns bounded, isolated process and server harnesses;
- `shell/` checks Bash adapters and production executable composition;
- `ui/` contains fast Browser Admin component tests;
- `scenario-coverage.json` is the reviewed mapping from every E2E scenario ID to
  `covered`, `partial`, or `missing` evidence.

Package-local unit/component tests intentionally remain beside their source. Moving
them here would make package feedback slower without improving system confidence.

## Running

```bash
npx playwright install chromium # once on a supported CI/developer OS
npm run test:system
npm test
```

`npm run test:system` builds production artifacts, validates the scenario manifest,
runs contract/integration suites, and drives the production Browser Admin through
real Chromium. On a host where Playwright does not provide a browser build, set
`PLAYWRIGHT_CHROMIUM_EXECUTABLE` to a compatible installed Chromium. `npm test`
additionally runs all colocated tests and shell process smoke.

Browser traces, screenshots, and video are disabled because one-time credentials may
appear in the DOM. Process helpers use bounded shutdown and value-free failure
messages; generated Playwright output is removed after both successful and failed
runs.

## Current audit

The manifest is authoritative for current automation status; historical Go-era E2E
reports are not TypeScript evidence. A scenario becomes `covered` only when all of
its acceptance criteria and required public adapters are automated. Partial evidence
must name its remaining gap, and missing scenarios must have a target suite.

As of `2026-08-16`, the manifest has `6 covered`, `56 partial`, and `0 missing`
scenarios. The root suite currently has `24` cross-package Vitest tests and `3`
real-Chromium tests. “No missing” means every scenario has direct automation, not
that the release matrix is complete. The highest-risk open work is:

1. expand real Chromium parity canaries to the remaining Browser acceptance matrix;
2. prove directory durability, crash/power-loss recovery, and Go → Node upgrades;
3. add fault-proxy corruption tests and exact canary scans;
4. enforce coverage gates and the remaining platform/client release matrix.
