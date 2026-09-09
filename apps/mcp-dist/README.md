# keyhort-mcp

Prebuilt Node.js 22+ stdio MCP servers for
[Keyhort](https://github.com/zhdanovme/keyhort). No repository checkout or local
build is required.

The package provides four executables:

- `keyhort-client-mcp mcp` exposes the `list_keys` and `save_key` MCP tools;
- `getkey` is a Bash helper that delegates one selected ID to the env injector;
- `keyhort-client-inject-env` reads `agent.toml` and injects mapped values into a
  child process;
- `keyhort-admin-mcp` has full Vault administrator authority.

Example agent MCP configuration:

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

Client MCP never reads `agent.toml` or retrieves an existing value. To use an ID
returned by `list_keys`, place `agent.toml` in the command's working directory:

```toml
[env]
github = "GITHUB_TOKEN"
```

Then run the Bash helper:

```bash
getkey github --reason "access the repository" -- gh repo view
```

Use a specific reason describing the operation that needs the key; it must be at most
140 characters.

`getkey` contains no TOML, network, or cryptographic implementation. It delegates
to `keyhort-client-inject-env`, which injects the selected value only into its child
process. An existing mapped environment variable is overwritten with a value-free
warning.

For a quick Unix-like shell launch:

```bash
KEYHORT_URL='https://vault.example.com' \
KEYHORT_API_KEY='keyhort1.api_...' \
npx --yes --package keyhort-mcp@0.1.0 keyhort-client-mcp mcp
```

The literal credential may be retained in shell history. Prefer a protected MCP
environment or an already-exported `KEYHORT_API_KEY` on shared machines.

Run the admin server only from a trusted administrator profile:

```bash
npx --yes --package keyhort-mcp@0.1.0 keyhort-admin-mcp
```

Admin MCP has no API credential environment variable. After startup, use
`admin_connect` with the Vault URL, then `admin_unlock` with the master key. Use
`admin_bootstrap` for a new empty Vault and save the returned one-time master key.

The admin server accepts master keys and plaintext secret values and returns
one-time credentials. Sensitive values can enter MCP transcripts or client logs.
Installing this package does not enable the admin server automatically.
