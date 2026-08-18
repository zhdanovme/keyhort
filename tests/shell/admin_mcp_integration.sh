#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
test_dir="$(mktemp -d)"
vault_pid=""

cleanup() {
  if [[ -n "$vault_pid" ]]; then
    kill "$vault_pid" 2>/dev/null || true
    wait "$vault_pid" 2>/dev/null || true
  fi
  rm -rf "$test_dir"
}
trap cleanup EXIT

port=$((24000 + RANDOM % 16000))
vault_url="http://127.0.0.1:${port}"

npm --prefix "$repo_root" run build --workspace @keyhort/vault-api >/dev/null
npm --prefix "$repo_root" run build --workspace @keyhort/admin-core >/dev/null
npm --prefix "$repo_root" run build --workspace @keyhort/admin-mcp >/dev/null
npm --prefix "$repo_root" run build --workspace @keyhort/vault >/dev/null
KEYHORT_VAULT_LISTEN="127.0.0.1:${port}" \
KEYHORT_VAULT_STATE_PATH="$test_dir/state.json" \
KEYHORT_VAULT_AUDIT_PATH="$test_dir/audit.jsonl" \
KEYHORT_VAULT_MASTER_PUBLIC_KEY_PATH="$test_dir/master-public.key" \
  node "$repo_root/apps/vault/dist/main.js" >"$test_dir/vault.log" 2>&1 &
vault_pid=$!

for _ in $(seq 1 50); do
  if curl --silent --fail "$vault_url/v1/state" >/dev/null; then
    break
  fi
  if ! kill -0 "$vault_pid" 2>/dev/null; then
    sed -n '1,120p' "$test_dir/vault.log" >&2
    exit 1
  fi
done

credential_path="$test_dir/credential"
node "$repo_root/tests/integration/admin_mcp.mjs" "$vault_url" "$credential_path"

credential="$(<"$credential_path")"
printf '[env]\ngithub = "GITHUB_TOKEN"\n' >"$test_dir/agent.toml"
catalog="$({
  cd "$test_dir"
  KEYHORT_URL="$vault_url" KEYHORT_API_KEY="$credential" \
    "$repo_root/node_modules/.bin/keyhort-client-mcp" list --json
})"
if [[ "$catalog" != *'"id": "github"'* || "$catalog" != *'"description": "repository token"'* ]]; then
  echo "agent catalog did not decrypt expected metadata" >&2
  exit 1
fi
if [[ "$catalog" == *'browser-admin-secret-value'* ]]; then
  echo "agent catalog exposed the secret value" >&2
  exit 1
fi

expected_hash="$(printf %s 'browser-admin-secret-value' | sha256sum | cut -d' ' -f1)"
actual_hash="$({
  cd "$test_dir"
  KEYHORT_URL="$vault_url" KEYHORT_API_KEY="$credential" \
    "$repo_root/node_modules/.bin/keyhort-client-inject-env" \
      exec --reason "run process integration" --secret github -- \
      node -e 'process.stdout.write(require("node:crypto").createHash("sha256").update(process.env.GITHUB_TOKEN).digest("hex"))'
})"
if [[ "$actual_hash" != "$expected_hash" ]]; then
  echo "inject-env child did not receive the expected value" >&2
  exit 1
fi

if grep -Eq 'browser-admin-secret-value|repository token' "$test_dir/state.json"; then
  echo "Vault state contains admin plaintext" >&2
  exit 1
fi
if ! grep -Fq 'run process integration' "$test_dir/audit.jsonl"; then
  echo "retrieval reason was not persisted to audit" >&2
  exit 1
fi
