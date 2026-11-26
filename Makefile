.PHONY: help setup dev backend frontend migrate migration test lint format

help:
	@echo "make setup               Install backend and frontend dependencies"
	@echo "make dev                 Migrate the database, then run backend + frontend"
	@echo "make migrate             Apply database migrations"
	@echo "make migration m='...'   Create a migration from model changes"
	@echo "make test                Run all tests"
	@echo "make lint                Lint and type-check everything"
	@echo "make format              Auto-format the backend"

# On Apple Silicon this also installs mlx-whisper for local transcription.
# Elsewhere, add faster-whisper with: cd backend && uv sync --extra faster
setup:
	@if [ "$$(uname -sm)" = "Darwin arm64" ]; then \
		cd backend && uv sync --extra mlx; \
	else \
		cd backend && uv sync; \
	fi
	cd frontend && npm install

dev: migrate
	./scripts/dev.sh

backend:
	cd backend && uv run uvicorn app.main:app --reload --reload-dir app --port 8000

frontend:
	cd frontend && npm run dev

migrate:
	cd backend && uv run alembic upgrade head

migration:
	@test -n "$(m)" || (echo "Usage: make migration m='describe the change'" && exit 1)
	cd backend && uv run alembic revision --autogenerate -m "$(m)"

test:
	cd backend && uv run pytest -q
	cd frontend && npm test

lint:
	cd backend && uv run ruff check . && uv run ruff format --check .
	cd frontend && npm run typecheck && npm run lint

format:
	cd backend && uv run ruff check . --fix && uv run ruff format .
