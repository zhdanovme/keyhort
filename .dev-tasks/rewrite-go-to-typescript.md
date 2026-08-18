# Rewrite Go Runtime in TypeScript

## Task

- Outcome: replace every Go runtime component with TypeScript/Node while preserving the Keyhort v1 behavior.
- Invariants: preserve the HTTP wire format, persisted snapshot and audit formats, cryptographic domains, CLI names, environment scrubbing, fail-closed retrieval, and existing trust boundaries.
- In scope: Vault, shared agent client, client MCP, inject-env CLI, tests, build wiring, and documentation.
- Out of scope: protocol v2 changes, database storage, policy changes, new deployment modes, and UI redesign.
- Validation: TypeScript unit/contract tests, complete workspace build, shell tests, and an admin-to-agent end-to-end flow.

## Decisions

| Decision       | Options                                                                       | Choice                               | Rationale                                                                                                                        |
| -------------- | ----------------------------------------------------------------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| Runtime        | Node or standalone bundled executable                                         | Node                                 | The repository already requires Node and the goal is one language/toolchain; bundling adds complexity without changing behavior. |
| Crypto sharing | New protocol package or reuse admin-core                                      | Reuse and extend portable admin-core | It already implements the Go-compatible primitives and vectors; moving it during the rewrite would add churn without user value. |
| Persistence    | Async storage abstraction or synchronous file operations                      | Synchronous file operations          | State is small, writes are rare, and synchronous operations preserve simple request serialization and crash semantics.           |
| Migration      | Parallel production implementations or direct replacement with contract tests | Direct replacement with tests        | This is a pre-release project; retaining both runtimes would defeat the single-toolchain outcome.                                |

## Actual Decisions

| Reason for Revision | Before | After | Scope Impact |
| ------------------- | ------ | ----- | ------------ |
