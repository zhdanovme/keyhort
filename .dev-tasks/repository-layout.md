# Repository layout

Status: **historical**. The Go-centric layout in this task was superseded by
[`rewrite-go-to-typescript.md`](./rewrite-go-to-typescript.md); current test placement
is defined in [`tests/README.md`](../tests/README.md).

## Task
- Outcome: all tests live under `tests/`; app-specific production code lives under its `apps/*`; reusable production code and contracts live under `packages/`; legacy root-level code directories are absent.
- Invariants: runtime behavior and public protocol remain unchanged; no production API is exported only for tests; all previous security coverage remains represented.
- In scope: Go package moves/imports, black-box test conversion, Vue/Bash test moves, build/test configuration and structure documentation.
- Out of scope: application behavior changes and protocol changes.
- Validation: normal and race Go tests, Vue and Bash tests, vet, production builds and running-service smoke checks.

## Decisions
| Decision | Options | Choice | Rationale |
| --- | --- | --- | --- |
| App packages | Root `internal/` / app-local | `apps/*/core` | Keeps ownership visible and deployable boundaries coherent. |
| Shared packages | Multiple root-level directories / `packages/*` | `packages/client` and `packages/protocol` | Keeps all reusable units under one top-level boundary; the two client apps share one security-sensitive Vault implementation. |
| Go tests | Colocated / centralized | External black-box packages under `tests/go` | Meets layout requirement without test-only production exports. |
| CLI private tests | Export parser / weaker coverage / binary test | Build and exercise real client binary | Tests user-visible parsing and secret handoff without widening API. |

## Actual Decisions
| Reason for Revision | Before | After | Scope Impact |
| --- | --- | --- | --- |
| Repository moved concurrently | `/home/coder/Documents/Codex/2026-08-13/control-slash-control` | `/home/coder/repos/keyhort` | Continued in the relocated worktree; no source behavior impact. |
| Client deployment boundary was clarified | One `apps/client` executable | `apps/client-mcp` and `apps/client-inject-env` with explicit binary names | Split catalog/save/MCP from plaintext-bearing process execution; shared only the authenticated Vault client. |
