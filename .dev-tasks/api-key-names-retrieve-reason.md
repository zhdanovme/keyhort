# API key names and retrieval reasons

## Task

- Outcome: every newly created API identity has a short human name used as its primary label, and every value retrieval carries an authenticated non-empty reason persisted in audit.
- Invariants: technical API IDs remain stable cryptographic identifiers; Vault never receives secret plaintext or credentials; MCP still has no raw-value retrieval result.
- In scope: protocol/OpenAPI, Vault audit, Go clients, admin core/MCP/UI, compatibility display for legacy unnamed identities, tests and specs.
- Out of scope: audit browsing UI, raw-secret MCP retrieval, external audit sinks.
- Validation: build, all tests, vet, generated-schema check, live named-identity and reasoned-retrieval flow.

## Decisions

| Decision | Options | Choice | Rationale |
| --- | --- | --- | --- |
| Identity label | Free description / short name | Required new `name`, `^[a-z][a-z0-9_-]{0,31}$` | Short, unambiguous, safe in UI, MCP and logs. |
| Name storage | Encrypted / plaintext operational metadata | Plaintext API record | Vault must write a readable name into audit without master access; this explicitly leaks the label as metadata. |
| Legacy records | Reject / synthesize / fallback display | Accept missing name and display technical ID until renamed | Keeps existing Vaults bootable without inventing misleading purpose labels. |
| Retrieval purpose | Unsigned header / query / signed header | Required signed `Keyhort-Retrieve-Reason` | Avoids URL leakage and prevents an intermediary from rewriting the audit purpose. |
| Retrieval surface | Add raw MCP retrieval / existing child execution | Existing `getkey` and inject-env only | Preserves the no-plaintext-result boundary; MCP instructions require the reason-bearing command. |

## Actual Decisions

| Reason for Revision | Before | After | Scope Impact |
| --- | --- | --- | --- |
| Live Codex MCP call exposed standard `_meta` rejection | Only name/arguments accepted in `tools/call` params | Accept and ignore protocol `_meta`; retain closed tool-argument schemas | Two-line interop fix plus regression fixture; no application behavior change. |
| User requested audit browsing in admin UI | Audit browsing was out of scope | Add a master-authenticated, bounded recent-audit view | One read-only Vault route plus admin-core/UI rendering; no audit mutation or search backend. |
