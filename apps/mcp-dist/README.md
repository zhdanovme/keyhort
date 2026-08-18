# keyhort-mcp

Prebuilt Node.js 22+ stdio MCP servers for
[Keyhort](https://github.com/zhdanovme/keyhort). No repository checkout or local
build is required.

The package provides two independent executables:

- `keyhort-client-mcp mcp` lists keys granted to one API identity and submits
  pending secrets;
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
