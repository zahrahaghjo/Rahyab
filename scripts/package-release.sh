#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="$ROOT/dist-release"
STAGE="$OUT_DIR/rahyab-release"
ZIP_PATH="$OUT_DIR/rahyab-release.zip"

rm -rf "$STAGE" "$ZIP_PATH"
mkdir -p "$STAGE"

copy_tree() {
  local src="$1"
  local dest="$2"
  mkdir -p "$dest"
  tar -C "$src" \
    --exclude ".env" \
    --exclude ".venv" \
    --exclude "venv" \
    --exclude "node_modules" \
    --exclude "__pycache__" \
    --exclude ".pytest_cache" \
    --exclude ".ruff_cache" \
    --exclude "dist" \
    --exclude ".vite" \
    --exclude "coverage" \
    --exclude "*.pyc" \
    --exclude "*.tsbuildinfo" \
    -cf - . | tar -C "$dest" -xf -
}

copy_if_exists() {
  local src="$1"
  local dest="$2"
  if [[ -e "$src" ]]; then
    if [[ -d "$src" ]]; then
      copy_tree "$src" "$dest"
    else
      mkdir -p "$(dirname "$dest")"
      cp "$src" "$dest"
    fi
  fi
}

copy_tree "$ROOT/backend" "$STAGE/backend"
copy_tree "$ROOT/frontend" "$STAGE/frontend"
copy_tree "$ROOT/docs" "$STAGE/docs"
copy_tree "$ROOT/tests" "$STAGE/tests"
copy_tree "$ROOT/scripts" "$STAGE/scripts"
copy_if_exists "$ROOT/.github" "$STAGE/.github"
copy_if_exists "$ROOT/.agents" "$STAGE/.agents"

for file in \
  .env.example \
  .gitignore \
  AGENTS.md \
  README.md \
  RESULTS.md \
  Makefile \
  docker-compose.yml \
  pyproject.toml
do
  copy_if_exists "$ROOT/$file" "$STAGE/$file"
done

find "$STAGE" -name ".env" -delete
find "$STAGE" -name ".env.*" ! -name ".env.example" ! -name ".env.sample" -delete

mkdir -p "$OUT_DIR"
(
  cd "$OUT_DIR"
  zip -qry "rahyab-release.zip" "rahyab-release"
)

echo "Wrote $ZIP_PATH"
