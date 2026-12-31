.PHONY: bootstrap db-up db-wait migrate seed reset-db test check-secrets frontend-ci backend-ci ci package

BACKEND_VENV := $(abspath backend/.venv/bin)
ifneq ($(wildcard $(BACKEND_VENV)/python),)
PYTHON := $(BACKEND_VENV)/python
PYTEST := $(BACKEND_VENV)/pytest
RUFF := $(BACKEND_VENV)/ruff
else
PYTHON ?= python
PYTEST ?= pytest
RUFF ?= ruff
endif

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
	LLM_MODE=mock $(PYTEST) -q tests backend/tests
	cd frontend && npm test

check-secrets:
	bash scripts/check-secrets.sh

frontend-ci:
	cd frontend && npm ci && npm run lint && npm test && npm run build
	cd frontend && npm run format:check

backend-ci:
	$(PYTHON) -m pip install -r backend/requirements-dev.txt
	$(RUFF) check backend tests
	$(RUFF) format --check backend/app/core tests
	LLM_MODE=mock $(PYTEST) -q tests backend/tests

ci: check-secrets frontend-ci backend-ci

package:
	bash scripts/package-release.sh
