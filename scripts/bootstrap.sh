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

warn_placeholder_jwt() {
  local file="$1"
  if [[ -f "$file" ]] && grep -Eq '^JWT_SECRET=(replace-with-long-random-secret|development-only-change-this-secret)$' "$file"; then
    echo "Warning: $file still uses a placeholder JWT_SECRET. Replace it with a long random value."
  fi
}

copy_if_missing "$ROOT/.env.example" "$ROOT/.env"
copy_if_missing "$ROOT/backend/.env.example" "$ROOT/backend/.env"
copy_if_missing "$ROOT/frontend/.env.example" "$ROOT/frontend/.env"

warn_placeholder_jwt "$ROOT/.env"
warn_placeholder_jwt "$ROOT/backend/.env"

docker compose up -d db
bash "$ROOT/scripts/wait-for-db.sh"

echo "Bootstrap complete. Next: migrate, seed, then start backend and frontend."
