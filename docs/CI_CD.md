# CI/CD

RahYab uses GitHub Actions. Delivery for this bootcamp is a source ZIP, not a cloud deploy.

## CI

Workflow: `.github/workflows/ci.yml`

Runs on pushes and pull requests targeting `main` or `develop`.

Frontend job, Node 22:

- `npm ci`
- `npm run lint`
- `npm test`
- `npm run build`
- `npm run format:check` currently reports existing Prettier drift on `develop`; CI records it and does not fail the job yet

Turn the format check into a required step after the frontend owner greens it.

Backend job, Python 3.12 and PostgreSQL 16:

- install `backend/requirements-dev.txt`
- `ruff check backend tests`
- `ruff format --check backend/app/core tests`
- `pytest -q tests backend/tests` with `LLM_MODE=mock`
- `alembic upgrade head` and `python seed.py`
- live `/health` and `/api/v1/health` checks

CI sets `TEST_DATABASE_URL` so PostgreSQL-only tests run. It does not use a real model key.

## CD

Workflow: `.github/workflows/cd.yml`

Runs on pushes to `main`, tags such as `v1.0.0`, or a manual GitHub run.

CD uses Node 22 and Python 3.12. It builds the frontend, checks that backend packages install, then writes `dist-release/rahyab-release.zip` and uploads it as the `rahyab-release` artifact.

The ZIP keeps source, migrations, seed, tests, example env files, README, and RESULTS. It excludes `.env`, virtualenvs, `node_modules`, and local caches.

## Local commands

```bash
make bootstrap
make migrate
make seed
make test
make ci
make package
RESET_DB=1 make reset-db
```

`make bootstrap` copies missing `.env` files and starts PostgreSQL. `make reset-db` deletes the local database volume, so it requires `RESET_DB=1`.
