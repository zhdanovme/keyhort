# Agent secret save

## Task
- Outcome: an authenticated agent can create or update its own encrypted pending secret without plaintext crossing the network; admin can later distribute it through the normal access matrix.
- Invariants: Vault never receives private credentials or plaintext; owner metadata grants no access; MCP never accepts a secret value; existing retrieve audit behavior remains unchanged.
- In scope: nullable master envelope, informational owner, agent PUT/DELETE authorization, CLI save from env/stdin, MCP instruction, tests and normative specs.
- Out of scope: a second storage collection, new crypto domains, raw-value MCP tools, `--value`, transport enforcement.
- Validation: Go unit/integration/race tests, vet, Vue tests/build, Bash tests, and binary builds.

## Decisions
| Decision | Options | Choice | Rationale |
| --- | --- | --- | --- |
| Agent record model | Separate collection / existing state | Existing state with pending inferred from nullable master | Reuses storage, crypto, catalog, retrieval and admin paths. |
| Authorization | Owner field / recipients matrix | Recipients matrix only | Owner remains audit metadata and cannot grant access. |
| Secret handoff | MCP argument / CLI env or stdin | CLI `--env` and `--stdin` | Keeps plaintext out of model/tool transcripts and argv. |
| MCP behavior | Save tool / instruction | Instruction only | A running MCP process cannot inherit an env var created later in the agent shell. |

## Actual Decisions
| Reason for Revision | Before | After | Scope Impact |
| --- | --- | --- | --- |
| Concurrent repository rename | Product contract observed as Keynary | Preserve current repository-wide Keyhort rename | Examples and environment names use `KEYHORT_*`. |
