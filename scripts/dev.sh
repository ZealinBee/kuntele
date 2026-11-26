#!/usr/bin/env bash
# Run the backend and frontend together. Ctrl+C stops both.
set -euo pipefail

cd "$(dirname "$0")/.."

cleanup() {
  # Stop every process this script started.
  kill 0 2>/dev/null || true
}
trap cleanup EXIT INT TERM

(cd backend && uv run uvicorn app.main:app --reload --port 8000) &
(cd frontend && npm run dev) &

wait
