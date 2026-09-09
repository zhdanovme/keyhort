#!/usr/bin/env bash
set -euo pipefail

task_tmp=$(mktemp -d)
trap 'rm -rf -- "$task_tmp"' EXIT

getkey_wrapper="$(dirname "$0")/../../apps/mcp-dist/getkey.bash"
if [[ ! -f "$getkey_wrapper" ]]; then
  printf 'getkey wrapper is missing from the MCP distribution\n' >&2
  exit 1
fi
source "$getkey_wrapper"

if getkey github >"$task_tmp/no-command.out" 2>"$task_tmp/no-command.err"; then
  printf 'getkey without a command unexpectedly succeeded\n' >&2
  exit 1
fi
if [[ -s "$task_tmp/no-command.out" ]]; then
  printf 'getkey without a command wrote to stdout\n' >&2
  exit 1
fi

captured=()
command() {
  captured=("$@")
}

getkey github --reason "run shell test" -- tool --flag
expected=(keyhort-client-inject-env exec --reason "run shell test" --secret github -- tool --flag)
if [[ "${captured[*]}" != "${expected[*]}" ]]; then
  printf 'unexpected forwarding: %s\n' "${captured[*]}" >&2
  exit 1
fi
