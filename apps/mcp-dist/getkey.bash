#!/usr/bin/env bash

getkey() {
  local secret_id="${1-}"
  shift || return 2
  if [[ "${1-}" != "--reason" || -z "${2-}" ]]; then
    printf 'usage: getkey SECRET_ID --reason TEXT -- COMMAND [ARG...]\n' >&2
    return 2
  fi
  local reason="$2"
  shift 2
  if [[ "${1-}" != "--" ]]; then
    printf 'usage: getkey SECRET_ID --reason TEXT -- COMMAND [ARG...]\n' >&2
    return 2
  fi
  shift
  if (( $# == 0 )); then
    printf 'usage: getkey SECRET_ID --reason TEXT -- COMMAND [ARG...]\n' >&2
    return 2
  fi
  command keyhort-client-inject-env exec --reason "$reason" --secret "$secret_id" -- "$@"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  getkey "$@"
fi
