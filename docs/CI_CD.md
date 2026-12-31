# CI/CD

RahYab uses GitHub Actions. Delivery for this bootcamp is a source ZIP, not a cloud deploy.

## CI

Workflow: `.github/workflows/ci.yml`

Runs on pushes and pull requests targeting `main` or `develop`. Newer runs on the same ref cancel older ones. The workflow token can only read repository contents.

Secret filename check:

- `bash scripts/check-secrets.sh` fails if Git tracks `.env`, private keys, or `secrets/` / `credentials/` paths
- `.env.example` and `.env.sample` remain allowed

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

CI sets `TEST_DATABASE_URL` so PostgreSQL-only tests run. It does not use a real model key. The CI database password and JWT secret are disposable runner values.

## CD

Workflow: `.github/workflows/cd.yml`

Runs on pushes to `main`, tags such as `v1.0.0`, or a manual GitHub run.

CD uses Node 22 and Python 3.12. It checks secret filenames, builds the frontend, checks that backend packages install, then writes `dist-release/rahyab-release.zip` and uploads it as the `rahyab-release` artifact.

The ZIP keeps source, migrations, seed, tests, example env files, README, and RESULTS. It excludes `.env`, virtualenvs, `node_modules`, private keys, and local caches. Packaging fails if any of those files remain.

CD does not deploy to a server and does not wait for the CI workflow. Keep `main` protected so only reviewed `develop` merges reach CD.

## Local commands

```bash
make bootstrap
make migrate
make seed
make test
make check-secrets
make ci
make package
RESET_DB=1 make reset-db
```

`make bootstrap` copies missing `.env` files and starts PostgreSQL on `127.0.0.1:5432`. It warns if `JWT_SECRET` is still the example placeholder. `make reset-db` deletes the local database volume, so it requires `RESET_DB=1`. When `backend/.venv` exists, `make test` and `make backend-ci` use that virtualenv.

See [`SECURITY.md`](SECURITY.md) for the related security notes and [`DEVOPS.md`](DEVOPS.md) for the full DevOps report.
