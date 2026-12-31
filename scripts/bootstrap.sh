#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

copy_if_missing() {
  local src="$1"
  local dest="$2"
  if [[ ! -f "$dest" ]]; then
    cp "$src" "$dest"
    echo "Created $dest"
  else
    echo "Keeping existing $dest"
  fi
}

copy_if_missing "$ROOT/.env.example" "$ROOT/.env"
copy_if_missing "$ROOT/backend/.env.example" "$ROOT/backend/.env"
copy_if_missing "$ROOT/frontend/.env.example" "$ROOT/frontend/.env"

docker compose up -d db
bash "$ROOT/scripts/wait-for-db.sh"

echo "Bootstrap complete. Next: migrate, seed, then start backend and frontend."
