#!/usr/bin/env bash
#
# Run the CAVS Dedup Playground.
#
#   ./run.sh              development server with hot reload (default)
#   ./run.sh prod         production build, then serve it
#   ./run.sh check        install, typecheck and build — no server
#
# Environment:
#   PORT   port to listen on (default 3000)
#
# The playground consumes the SDK from source via `file:../sdk`, so this builds the
# SDK first when its dist/ is missing or older than its sources. Skipping that is how
# you end up debugging the app against a stale SDK.

set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
sdk="$(cd "$here/../sdk" && pwd)"
mode="${1:-dev}"
port="${PORT:-3000}"

bold() { printf '\033[1m%s\033[0m\n' "$1"; }
warn() { printf '\033[33m%s\033[0m\n' "$1"; }
die()  { printf '\033[31m%s\033[0m\n' "$1" >&2; exit 1; }

# --- prerequisites ---------------------------------------------------------

command -v node >/dev/null 2>&1 || die "node is not installed. Node 18 or newer is required."

node_major="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$node_major" -lt 18 ]; then
  die "Node $(node -v) is too old. The SDK uses the global fetch and Web Streams, which need Node 18+."
fi

# --- configuration ---------------------------------------------------------

# Created rather than assumed: the app renders a setup screen when the token is
# missing, and a missing file makes that look like a bug instead of a first run.
if [ ! -f "$here/.env.local" ]; then
  cp "$here/.env.example" "$here/.env.local"
  warn "Created .env.local from .env.example."
  warn "Fill in CAVS_TOKEN and CAVS_ORG before the app can reach a Hub."
  echo
fi

if ! grep -qE '^CAVS_TOKEN=cavs_' "$here/.env.local" 2>/dev/null; then
  warn "CAVS_TOKEN in .env.local does not look like a service-account token (cavs_...)."
  warn "The app will start and show its setup screen until you set one."
  echo
fi

# --- the SDK ---------------------------------------------------------------

build_sdk=0
if [ ! -f "$sdk/dist/index.js" ]; then
  build_sdk=1
else
  # Any source newer than the built entrypoint means dist/ is stale.
  if [ -n "$(find "$sdk/src" -name '*.ts' -newer "$sdk/dist/index.js" -print -quit 2>/dev/null)" ]; then
    build_sdk=1
  fi
fi

if [ ! -d "$sdk/node_modules" ]; then
  bold "Installing SDK dependencies…"
  (cd "$sdk" && npm install --no-audit --no-fund)
  build_sdk=1
fi

if [ "$build_sdk" -eq 1 ]; then
  bold "Building @bitlakelab/dedup-sdk…"
  (cd "$sdk" && npm run build)
fi

# --- the app ---------------------------------------------------------------

if [ ! -d "$here/node_modules" ]; then
  bold "Installing playground dependencies…"
  (cd "$here" && npm install --no-audit --no-fund)
fi

cd "$here"

case "$mode" in
  dev)
    bold "Starting the dev server on http://localhost:$port"
    exec npx next dev --port "$port"
    ;;
  prod)
    bold "Building for production…"
    npx next build
    bold "Serving on http://localhost:$port"
    exec npx next start --port "$port"
    ;;
  check)
    bold "Typechecking the SDK…"
    (cd "$sdk" && npx tsc --noEmit && npx vitest run)
    bold "Typechecking the app…"
    npx tsc --noEmit
    bold "Building the app…"
    npx next build
    bold "All checks passed."
    ;;
  *)
    die "Unknown mode '$mode'. Use: dev | prod | check"
    ;;
esac
