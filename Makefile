.PHONY: bootstrap db-up db-wait migrate seed reset-db test frontend-ci backend-ci ci package

bootstrap:
	bash scripts/bootstrap.sh

db-up:
	docker compose up -d db

db-wait:
	bash scripts/wait-for-db.sh

migrate:
	cd backend && .venv/bin/alembic upgrade head

seed:
	cd backend && .venv/bin/python seed.py

reset-db:
	bash scripts/reset-db.sh

test:
	LLM_MODE=mock pytest -q tests backend/tests
	cd frontend && npm test

frontend-ci:
	cd frontend && npm ci && npm run lint && npm test && npm run build
	cd frontend && npm run format:check

backend-ci:
	python -m pip install -r backend/requirements-dev.txt
	ruff check backend tests
	ruff format --check backend/app/core tests
	LLM_MODE=mock pytest -q tests backend/tests

ci: frontend-ci backend-ci

package:
	bash scripts/package-release.sh
