#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

fail=0

is_allowed_env_example() {
  local path="$1"
  case "$path" in
    .env.example|*/.env.example|.env.sample|*/.env.sample) return 0 ;;
    *) return 1 ;;
  esac
}

report() {
  echo "Secret check failed: $1"
  fail=1
}

check_path() {
  local path="$1"
  local base
  base="$(basename "$path")"

  if [[ "$base" == ".env" ]] || [[ "$base" == .env.* ]]; then
    if ! is_allowed_env_example "$path"; then
      report "forbidden env file $path"
    fi
  fi

  case "$base" in
    *.pem|*.key|*.p12|*.pfx|id_rsa|id_ed25519)
      report "forbidden key file $path"
      ;;
  esac

  case "$path" in
    secrets/*|credentials/*|*/secrets/*|*/credentials/*)
      report "forbidden secret path $path"
      ;;
  esac
}

if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  while IFS= read -r path; do
    [[ -n "$path" ]] && check_path "$path"
  done < <(git ls-files)
else
  while IFS= read -r path; do
    [[ -n "$path" ]] && check_path "${path#./}"
  done < <(find . -type f \
    ! -path './.git/*' \
    ! -path './frontend/node_modules/*' \
    ! -path './backend/.venv/*' \
    ! -path './dist-release/*' \
    ! -path './frontend/dist/*')
fi

if [[ "$fail" -ne 0 ]]; then
  exit 1
fi

echo "Secret filename check passed"
