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
    --exclude ".env.*" \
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
    --exclude "*.pem" \
    --exclude "*.key" \
    --exclude "*.p12" \
    --exclude "*.pfx" \
    --exclude "secrets" \
    --exclude "credentials" \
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

copy_example_env() {
  local src="$1"
  local dest="$2"
  if [[ -f "$src" ]]; then
    mkdir -p "$(dirname "$dest")"
    cp "$src" "$dest"
  fi
}

copy_tree "$ROOT/backend" "$STAGE/backend"
copy_tree "$ROOT/frontend" "$STAGE/frontend"
copy_tree "$ROOT/docs" "$STAGE/docs"
copy_tree "$ROOT/tests" "$STAGE/tests"
copy_tree "$ROOT/scripts" "$STAGE/scripts"
copy_if_exists "$ROOT/.github" "$STAGE/.github"
copy_if_exists "$ROOT/.agents" "$STAGE/.agents"
copy_if_exists "$ROOT/.claude" "$STAGE/.claude"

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

copy_example_env "$ROOT/backend/.env.example" "$STAGE/backend/.env.example"
copy_example_env "$ROOT/frontend/.env.example" "$STAGE/frontend/.env.example"

find "$STAGE" -name ".env" -delete
find "$STAGE" -name ".env.*" ! -name ".env.example" ! -name ".env.sample" -delete
find "$STAGE" \( -name "*.pem" -o -name "*.key" -o -name "*.p12" -o -name "*.pfx" \) -delete

forbidden="$(
  find "$STAGE" \( \
    -name ".env" -o \
    -name ".env.*" ! -name ".env.example" ! -name ".env.sample" -o \
    -name "*.pem" -o \
    -name "*.key" -o \
    -name "*.p12" -o \
    -name "*.pfx" -o \
    -name "node_modules" -o \
    -name ".venv" -o \
    -name "venv" \
  \) -print
)"

if [[ -n "$forbidden" ]]; then
  echo "Release package contains forbidden files:"
  echo "$forbidden"
  exit 1
fi

if [[ ! -f "$STAGE/.env.example" || ! -f "$STAGE/backend/.env.example" || ! -f "$STAGE/frontend/.env.example" ]]; then
  echo "Release package is missing required .env.example files"
  exit 1
fi

mkdir -p "$OUT_DIR"
(
  cd "$OUT_DIR"
  zip -qry "rahyab-release.zip" "rahyab-release"
)

if zipinfo -1 "$ZIP_PATH" | grep -E '(^|/)\.env($|\.)|(^|/)[^/]+\.(pem|key|p12|pfx)$|(^|/)node_modules/|(^|/)\.venv/|(^|/)venv/' | grep -Ev '(^|/)\.env\.(example|sample)$' >/dev/null; then
  echo "Release ZIP contains forbidden secret or dependency files"
  exit 1
fi

echo "Wrote $ZIP_PATH"
