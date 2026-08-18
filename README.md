# Keyhort

> Encrypted, command-scoped secret delivery for coding agents.

Keyhort lets a coding agent launch a child process with granted credentials while
keeping raw values out of the central Vault and agent-facing MCP responses. Values
are decrypted locally and injected only into the selected child process environment.

Keyhort reduces accidental disclosure and the impact of a Vault compromise. It does
not protect secrets from a compromised administrator host, agent host, or child
process.

> [!IMPORTANT]
> Keyhort is pre-1.0. Review the [security model](#security-model) and
> [protocol specification](control/SPEC.md) before using it with production
> credentials.

## Start here

| Goal                                                   | Where to go                               |
| ------------------------------------------------------ | ----------------------------------------- |
| Try the complete system locally                        | [Local demo](#local-demo)                 |
| Connect an agent to an existing Vault                  | [Agent setup](#agent-setup)               |
| Install the MCP servers without cloning the repository | [MCP setup](#mcp-setup)                   |
| Understand the architecture and trust boundaries       | [System overview](docs/specs/overview.md) |
| Implement or audit the protocol                        | [Protocol specification](control/SPEC.md) |

## Local demo

Requires Node.js 22 or newer, npm, and a Unix-like shell for `getkey`.

The public `keyhort-mcp` package contains the MCP servers only. The Vault, Browser
Admin, and injection client in this demo run from the repository.

### 1. Build and start the Vault

```bash
npm ci
npm run build
export PATH="$PWD/node_modules/.bin:$PATH"
keyhort-vault
```

The Vault listens on `:8080` and stores encrypted state under `./data` by default.

### 2. Initialize it with Browser Admin

In another terminal:

```bash
npm run dev --workspace @keyhort/admin-web
```

Open the URL printed by Vite, connect to `http://127.0.0.1:8080`, and:

1. Initialize the empty Vault and save the one-time master key.
2. Create an API identity and copy its one-time credential to the agent host.
3. Add a secret and grant it to the identity.

Browser Admin handles the master key. For a real deployment, serve it from a trusted
origin over TLS and allow that origin through `KEYHORT_VAULT_CORS_ORIGINS`.

## Agent setup

Configure the Vault URL and the one-time API credential on the agent host:

```bash
export KEYHORT_URL=http://127.0.0.1:8080
export KEYHORT_API_KEY='keyhort1.api_...'
```

Create `agent.toml` in the working directory to map each secret ID to the environment
variable expected by the target program:

```toml
[env]
github = "GITHUB_TOKEN"
```

List the granted catalog or run a command with one secret:

```bash
keyhort-client-mcp list --json

keyhort-client-inject-env exec \
  --reason "access the repository" \
  --secret github \
  -- your-command
```

For the shorter shell wrapper:

```bash
source apps/client-inject-env/getkey.bash
getkey github --reason "access the repository" -- your-command
```

Keyhort does not print the secret. `KEYHORT_URL` and `KEYHORT_API_KEY` are removed
from the child environment, while `GITHUB_TOKEN` is available only to
`your-command` and its descendants.

## MCP setup

The public `keyhort-mcp` package provides two independent Node.js 22+ stdio servers:

| Executable               | Authority                                                                         |
| ------------------------ | --------------------------------------------------------------------------------- |
| `keyhort-client-mcp mcp` | Lists granted keys and submits pending secrets for one API identity.              |
| `keyhort-admin-mcp`      | Full Vault administration, including bootstrap, credentials, secrets, and grants. |

Configure the agent server in an MCP client with a pinned package version:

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

Use the MCP client's protected environment or secret facility for
`KEYHORT_API_KEY`. The client server exposes catalog discovery and pending-secret
submission, but no tool that retrieves an existing raw value.

`save_key` accepts a plaintext MCP input. When that value must stay out of the MCP
transcript, use the CLI `save --env` or `save --stdin` path instead.

> [!WARNING]
> Run `keyhort-admin-mcp` only in a trusted administrator profile. It accepts master
> keys and plaintext secret values and returns one-time credentials, so sensitive
> data may enter MCP transcripts or client logs.

See the [`keyhort-mcp` package README](apps/mcp-dist/README.md) for the admin launch
flow and shell examples.

## How it works

```mermaid
flowchart LR
    Admin["Admin client"] -->|"encrypts and grants"| Vault["Vault: ciphertexts and audit"]
    Agent["Coding agent"] -->|"secret ID, reason, command"| Client["Local Keyhort client"]
    Client -->|"signed retrieval"| Vault
    Vault -->|"recipient ciphertext"| Client
    Client -->|"plaintext only in child env"| Child["Child process"]
    Client -.->|"raw value is never returned"| Agent
```

| Component                   | Responsibility                                                             | Trust boundary                  |
| --------------------------- | -------------------------------------------------------------------------- | ------------------------------- |
| Browser Admin / admin MCP   | Bootstrap, identities, secrets, grants, and audit                          | Trusted administrator host      |
| Vault                       | Signed requests, encrypted state, recipient filtering, and retrieval audit | Has no private decryption keys  |
| Client MCP                  | Catalog discovery and pending-secret submission                            | Cannot retrieve existing values |
| Injection client / `getkey` | Local retrieval, decryption, and child-process launch                      | Trusted agent host              |

The Vault releases an allowed ciphertext only after persisting its metadata-only
retrieval event. That event proves Vault delivery, not that the child process used
the secret.

## Security model

Keyhort separates discovery from use: an agent can discover granted IDs and
descriptions through MCP, but existing values have no raw-value retrieval tool.
Their normal use path is a selected child process environment.

| Scenario                                            | Guarantee or limitation                                                                                                                                                                                              |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vault host or persisted files are compromised       | The attacker gets ciphertexts, public keys, IDs, grants, audit metadata, sizes, and timing—not the master key, API credentials, descriptions, or values needed to decrypt them.                                      |
| Agent-facing MCP transcript is exposed              | Catalog results contain no existing value ciphertext or plaintext. A value submitted through `save_key` is plaintext input by design.                                                                                |
| An API credential or agent host is compromised      | All values granted to that API identity are exposed.                                                                                                                                                                 |
| The master key or administrator host is compromised | Managed secrets and derived API credentials are exposed.                                                                                                                                                             |
| A child process is compromised                      | It can read, print, or exfiltrate the values injected into it.                                                                                                                                                       |
| The network or Vault is actively hostile            | TLS protects traffic from network observers; a hostile Vault can still deny service or replay old valid responses. Keyhort v1 does not guarantee freshness, availability, or honest audit after full Vault takeover. |

Revoking a grant prevents future retrieval; it cannot erase a value already observed
by a recipient. Keyhort assumes trusted administrator and agent hosts and does not
make a hostile runtime safe.

## Development

Run the same primary checks used by CI:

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
- [Cross-package tests](tests/README.md) — suite layout, commands, and current
  automation status.

The files under `control/spec/` are normative and take precedence if documentation
disagrees.
