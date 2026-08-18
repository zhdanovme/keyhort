# Browser admin and admin MCP

## Task
- Outcome: browser admin and full-authority stdio admin MCP directly manage Vault through one portable TypeScript admin core; no privileged admin daemon is required.
- Invariants: Vault never receives master/API credentials/descriptions/values in plaintext; Vault wire semantics and agent behavior remain compatible; UI and MCP keep master material only in process memory; mutations remain full-state validated replacements.
- In scope: Vault OpenAPI, portable crypto/protocol/admin packages, direct Vue admin, full admin MCP, Swagger API documentation with usage instructions, browser CORS, tests, builds and normative docs.
- Out of scope: persistence of master credentials, raw read-back of existing secret values, TLS enforcement, automatic conflict merge, changes to agent authorization or retrieval behavior.
- Validation: Go tests/vet/build, TypeScript unit/UI/MCP tests and builds, Go-to-TypeScript compatibility vectors, shell tests, and a browser-to-Vault integration path.

## Decisions
| Decision | Options | Choice | Rationale |
| --- | --- | --- | --- |
| Shared runtime | TypeScript / Go WASM / Rust WASM | Portable TypeScript | Vue and Node MCP consume the same source without a second FFI/runtime layer. |
| Browser transport | Local daemon / direct Vault | Direct Vault | Keeps plaintext and master in the client while removing the privileged daemon. |
| Network contract | Admin REST / Vault REST | Vault OpenAPI only | There is no admin server after the migration. |
| Admin clients | Shared session / independent sessions | Independent in-memory sessions | Browser and MCP have separate lifecycles and Vault revision CAS handles concurrency. |
| Browser access | Same-origin proxy / CORS | Configured Vault CORS | Direct cross-origin browser requests and signed custom headers require preflight. |
| API explorer | Treat Swagger as admin UI / documentation app | Documentation app with instructions | Generic Swagger cannot implement local crypto/admin workflows. |
| Compatibility | Reimplement from prose / cross-runtime vectors | Cross-runtime vectors | KDF, Ed25519, canonical JSON and XChaCha must remain byte-compatible with Go. |

## Actual Decisions
| Reason for Revision | Before | After | Scope Impact |
| --- | --- | --- | --- |
