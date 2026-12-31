#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [[ "${RESET_DB:-}" != "1" ]]; then
  echo "This deletes the local RahYab Postgres volume and recreates demo data."
  echo "Re-run with RESET_DB=1 to continue."
  exit 1
fi

docker compose down -v
docker compose up -d db
bash "$ROOT/scripts/wait-for-db.sh"

if [[ ! -x "$ROOT/backend/.venv/bin/python" ]]; then
  echo "Create backend/.venv and install requirements before reset."
  exit 1
fi

(
  cd "$ROOT/backend"
  .venv/bin/alembic upgrade head
  .venv/bin/python seed.py
)

echo "Database reset, migrated, and seeded."
