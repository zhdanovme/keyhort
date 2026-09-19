# Keyhort

> Centralized keys for AI agents.

Keyhort combines encrypted storage, scoped access, process-only delivery, and
retrieval audit in one control plane.

1. **Centralized encrypted key storage.** Compromising the Vault host alone
   exposes ciphertexts and metadata, but does not reveal plaintext key values.
2. **One API credential and scoped grants per agent.** Each agent can access only
   the centralized keys granted to its API identity by an administrator.
3. **The key enters the process, not the chat history.** Existing values are
   decrypted on the agent host and injected only into the selected child process
   environment.
4. **Centralized audit of agent retrievals.** Before sending a ciphertext, the
   Vault records the identity, secret ID, reason, and result of every retrieval.

> [!IMPORTANT]
> Keyhort is pre-1.0. Review the [security boundaries](#security-boundaries) and
> [protocol specification](control/SPEC.md) before using production credentials.

## How it works

```mermaid
flowchart LR
    Admin["Administrator"] -->|"encrypts keys and assigns grants"| Vault["Vault<br/>ciphertexts + grants + audit"]
    Agent["AI agent<br/>API identity"] -->|"secret ID + reason + command"| Host["Trusted agent host"]
    Host -->|"signed retrieval"| Vault
    Vault -->|"granted ciphertext<br/>after audit is recorded"| Host
    Host -->|"decrypts locally and injects env"| Child["Selected child process"]
    Host -.->|"existing value is never returned"| Agent
```

Client MCP is the default agent-host interface. It lets an agent discover granted
key IDs and save its own pending secrets, but never returns an existing value.
Using an existing value is a separate env-injection operation exposed by the
`getkey` Bash helper.

## Set up Keyhort

Requires Node.js 22 or newer and npm. An MCP client is needed for the default agent
interface; a Unix-like shell is needed only for the optional `getkey` wrapper.

### 1. Build and start the Vault

```bash
npm ci
npm run build
npm run vault
```

For local use, the Vault listens on `http://127.0.0.1:8080` and stores encrypted
state under `./data` by default.

> [!WARNING]
> Vault does not lock its storage path and does not detect a second instance
> pointed at the same `./data`. Running two Vault processes against the same path is
> the operator's responsibility to prevent (process supervisor, deploy tooling); Vault
> itself may silently lose a concurrent write (including a `revoke`) between them.

### 2. Initialize with Browser Admin

In another terminal:

```bash
npm run admin-web
```

Open the URL printed by Vite, connect to `http://127.0.0.1:8080`, and:

1. Initialize the empty Vault and save the master key shown during bootstrap.
2. Create an API identity and copy its credential to the agent host. It is shown
   only when created, but remains valid until revoked.
3. Add a secret and grant it to the identity.

Browser Admin handles the master key. For a real deployment, serve it from a trusted
origin over TLS and allow that origin through `KEYHORT_VAULT_CORS_ORIGINS`.

### 3. Connect Client MCP to the agent

The public `keyhort-mcp` package provides the default Node.js 22+ stdio server:

```json
{
  "mcpServers": {
    "keyhort": {
      "command": "npx",
      "args": [
        "--yes",
        "--package",
        "keyhort-mcp@0.1.0",
        "keyhort-client-mcp",
        "mcp"
      ],
      "env": {
        "KEYHORT_URL": "https://vault.example.com",
        "KEYHORT_API_KEY": "keyhort1.api_..."
      }
    }
  }
}
```

Put `KEYHORT_API_KEY` in the MCP client's protected environment or secret facility.
The credential is reusable until revoked; it is not a one-time credential.

### 4. Work with keys through MCP

The agent receives two tools:

- `list_keys` lists the IDs and descriptions granted to its identity, without
  plaintext or ciphertext values.
- `save_key` creates or updates an identity-owned pending secret. The agent can
  update it until an administrator adopts it; it cannot overwrite a managed secret
  or another identity's pending secret.

Client MCP never returns an existing secret value. `save_key` accepts a new value as
MCP input, so that submitted value may appear in the client transcript. To save it
without putting it in the transcript, use the CLI `save --env` or `save --stdin`
path instead.

## Optional: inject a key into a process

When a program needs an existing value, the env-injection client retrieves and
decrypts it on the trusted agent host, then launches only the selected child process
with the mapped environment variable.

Configure the Vault connection on the agent host:

```bash
export KEYHORT_URL=http://127.0.0.1:8080
export KEYHORT_API_KEY='keyhort1.api_...'
```

Create `agent.toml` in the working directory:

```toml
[env]
github = "GITHUB_TOKEN"
```

This file contains only the mapping from a Keyhort secret ID (`github`) to the
environment variable expected by the program (`GITHUB_TOKEN`). It does not contain
the secret value.

Run a command with the secret:

```bash
keyhort-client-inject-env exec \
  --reason "access the repository" \
  --secret github \
  -- gh repo view
```

The public `keyhort-mcp` package also installs the shorter Bash helper:

```bash
getkey github --reason "access the repository" -- gh repo view
```

The reason must describe the specific operation that needs the key and be no longer
than 140 characters.

Keyhort does not print the secret. `KEYHORT_URL` and `KEYHORT_API_KEY` are removed
from the child environment, while `GITHUB_TOKEN` is available only to the command
and its descendants. If `GITHUB_TOKEN` already exists, the client writes a warning
without either value and then overwrites it according to the TOML mapping.

## Security boundaries

| Scenario                                        | Guarantee or limitation                                                                                                                              |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vault host or persisted files are compromised   | The attacker gets ciphertexts, public keys, IDs, grants, audit metadata, sizes, and timing—not private decryption keys or plaintext values.          |
| Agent-facing MCP transcript is exposed          | Existing values are absent. A new value submitted through `save_key` is plaintext MCP input by design.                                               |
| API credential or agent host is compromised     | Every value granted to that API identity may be exposed.                                                                                             |
| Master key or administrator host is compromised | Managed secrets and derived API credentials may be exposed.                                                                                          |
| Child process is compromised                    | It can read, print, or exfiltrate values injected into it.                                                                                           |
| Vault is actively hostile                       | It can deny service or replay old valid responses. Keyhort v1 does not guarantee freshness, availability, or honest audit after full Vault takeover. |
| Two Vault processes share the same storage path | Not prevented or detected. Concurrent writes (state, revoke) may be silently lost; keep instances-per-path 1:1 operationally.                        |

An audit event proves that the Vault delivered a ciphertext, not that the child
process used the secret. Revoking a grant prevents future retrieval; it cannot erase
a value already observed by a recipient.

## Administrator MCP

`keyhort-admin-mcp` provides full Vault administration, including bootstrap,
credentials, secrets, grants, and audit.

> [!WARNING]
> Run it only in a trusted administrator profile. It accepts master keys and
> plaintext values, and returns credentials that are displayed only when created,
> so sensitive data may enter MCP transcripts or client logs.

See the [`keyhort-mcp` package README](apps/mcp-dist/README.md) for launch and shell
examples.

## Development

Run the primary checks used by CI:

```bash
npm run format:check
npm run check:generated
npm test
```

Build the publishable MCP package with:

```bash
npm run bundle:mcp
npm pack ./apps/mcp-dist
```

## Documentation

- [System overview](docs/specs/overview.md) — architecture, trust boundaries,
  runtime flows, and code navigation.
- [Protocol specification](control/SPEC.md) — normative behavior and component
  contracts.
- [Agent interfaces](control/spec/agent.md) — configuration, CLI, `getkey`, and MCP
  contracts.
- [Vault contract](control/spec/vault.md) — storage, audit, endpoints, and operations.
- [Test strategy](docs/specs/test-strategy.md) and
  [E2E scenarios](docs/specs/e2e-test-scenarios.md) — verification approach and
  acceptance coverage.
- [Cross-package tests](tests/README.md) — suite layout, commands, and automation.

Files under `control/spec/` are normative and take precedence if documentation
disagrees.
