# DevOps report

This document records the DevOps work for RahYab on branch `feature/devops-ci-cd`. It covers repository setup, local operations, CI/CD, delivery packaging, security hardening, and the checks that were actually run.

Shorter operating notes also live in [`CI_CD.md`](CI_CD.md) and [`SECURITY.md`](SECURITY.md). Root [`RESULTS.md`](../RESULTS.md) remains the acceptance report for product scenarios and must contain only verified product outcomes.

## 1. Role and scope

The DevOps work on this branch is to make the existing modular monolith repeatable to set up, check, and deliver:

- React, TypeScript, Vite, and Tailwind frontend
- FastAPI, Pydantic, and SQLAlchemy Async backend
- PostgreSQL 16 and Alembic
- Offline AI mode with `LLM_MODE=mock`

The bootcamp delivery is a source ZIP. This branch does not add a cloud host, containerized app images, or production secrets, because the repository does not provide a deploy target.

Work stayed on `feature/devops-ci-cd`, branched from `develop`, and followed [`GIT_WORKFLOW.md`](GIT_WORKFLOW.md). Pull requests target `develop`. `main` is the release branch that CD packages.

## 2. Starting point

Before this branch, `develop` already had the application, Compose Postgres, env examples, pytest suites, and seed data. It did not have:

- GitHub Actions CI or CD
- A Makefile for common DevOps commands
- Bootstrap, wait, reset, or packaging scripts
- A documented Node 22 requirement for the current frontend lockfile
- CI checks that fail when secret filenames are committed

Local review also found delivery and setup defects that would leak or confuse a teammate:

- `.gitignore` began with a Markdown fence in the earlier starter copy
- `frontend/.env.example` contained a literal `\n` in that starter copy
- The active GitHub `develop` checkout was used for the real branch work
- Frontend Vitest needs Node 22 because `undici` 8.14.1 requires Node `>=22.19.0`

## 3. What this branch adds

### 3.1 Local operations

| File | Purpose |
| --- | --- |
| `Makefile` | Named commands for bootstrap, database, tests, CI equivalents, secret scan, and packaging |
| `scripts/bootstrap.sh` | Copies missing `.env` files from examples, starts Compose Postgres, waits until it is ready, and warns if `JWT_SECRET` is still a placeholder |
| `scripts/wait-for-db.sh` | Polls `pg_isready` inside the Compose database container, using `POSTGRES_USER` and `POSTGRES_DB` from the environment or root `.env` |
| `scripts/reset-db.sh` | Recreates the local volume, then migrates and seeds. It runs only when `RESET_DB=1` |
| `scripts/package-release.sh` | Builds `dist-release/rahyab-release.zip` for delivery |
| `scripts/check-secrets.sh` | Fails if Git tracks real env files, private keys, or secret directories |

Typical local path:

```bash
make bootstrap
make migrate
make seed
```

Then start the backend on port 8000 and the frontend on port 5173, as described in the root README.

`make test` runs backend pytest with `LLM_MODE=mock` and frontend Vitest. `make ci` runs the secret scan, frontend CI commands, and backend CI commands. When `backend/.venv` exists, `make test` and `make backend-ci` use that virtualenv. `make backend-ci` needs a reachable PostgreSQL if the Postgres-only tests should run; set `TEST_DATABASE_URL` for that.

`RESET_DB=1 make reset-db` deletes `rahyab_postgres_data`. Use it only for a local empty-database check.

### 3.2 Environment and ignore rules

- Root `.env.example` documents Postgres, JWT, cookie, CORS, and mock LLM settings.
- `backend/.env.example` documents the same backend settings and optional `TEST_DATABASE_URL`.
- `frontend/.env.example` contains only `VITE_API_BASE_URL`. The browser never receives `LLM_API_KEY` or `JWT_SECRET`.
- `.gitignore` ignores real `.env` files, keeps `.env.example` and `.env.sample`, and ignores `dist-release/`.
- Real `.env` files stay untracked. They are created locally by `make bootstrap`.

### 3.3 Continuous integration

Workflow: [`.github/workflows/ci.yml`](../.github/workflows/ci.yml)

Triggers:

- push to `main` or `develop`
- pull request targeting `main` or `develop`

Controls:

- `permissions: contents: read`
- checkout does not persist Git credentials
- official actions are pinned to commit SHAs
- a newer run on the same ref cancels the older run
- each job has a timeout

Jobs:

1. **Secret filename check**  
   Runs `bash scripts/check-secrets.sh`. The job fails if the commit tracks `.env`, `.env.*` other than examples, `*.pem`, `*.key`, `*.p12`, `*.pfx`, SSH private key filenames, or `secrets/` / `credentials/` paths.

2. **Frontend checks** on Node 22  
   `npm ci`, `npm run lint`, `npm test`, `npm run build`.  
   `npm run format:check` still reports existing Prettier drift on `develop`. CI records that step with `continue-on-error: true` until the frontend owner greens it.

3. **Backend checks** on Python 3.12 with PostgreSQL 16  
   Installs `backend/requirements-dev.txt`, runs Ruff, runs `pytest -q tests backend/tests` with `LLM_MODE=mock` and `TEST_DATABASE_URL`, then `alembic upgrade head`, `python seed.py`, and live `/health` plus `/api/v1/health` checks.

CI database and JWT values are disposable runner values. They are not production secrets.

The first frontend CI run on this branch used Node 20 and failed because Vitest workers could not start jsdom/`undici`. The workflows now use Node 22, matching the lockfile.

### 3.4 Continuous delivery

Workflow: [`.github/workflows/cd.yml`](../.github/workflows/cd.yml)

Triggers:

- push to `main`
- tags matching `v*`
- manual `workflow_dispatch`

CD checks secret filenames, builds the frontend on Node 22, confirms backend requirements install on Python 3.12, runs `scripts/package-release.sh`, and uploads `dist-release/rahyab-release.zip` as the `rahyab-release` artifact.

CD packages the repository. It does not deploy to a server, and it does not wait for the CI workflow. Keep `main` protected so only reviewed `develop` merges reach packaging.

### 3.5 Delivery ZIP

`make package` or CD writes `dist-release/rahyab-release.zip`.

The archive keeps:

- backend and frontend source
- migrations and seed
- tests and docs
- scripts, Makefile, Compose file, GitHub workflows, and the `.agents` / `.claude` git-flow skills
- `.env.example` files
- README, AGENTS.md, and `RESULTS.md` when that file exists

The archive excludes:

- real `.env` files
- virtualenvs and `node_modules`
- private keys and secret directories
- local caches, `dist`, and coverage output

Packaging then fails if a forbidden file is still in the staged tree or ZIP, or if any required `.env.example` file is missing.

`dist-release/` is gitignored. Download the ZIP from the CD artifact when CD has run on `main` or a version tag.

## 4. Security work

The repository is public. Security work on this branch is aimed at keeping secrets out of Git and the delivery ZIP, limiting GitHub token rights, and keeping local Postgres off the LAN.

### 4.1 Added on this branch

- CI and CD use least-privilege `contents: read` and `persist-credentials: false`.
- Actions are pinned to commit SHAs rather than moving major tags.
- `scripts/check-secrets.sh` runs locally, in CI, and in CD.
- Packaging excludes secret files and fails closed if they remain.
- `docker-compose.yml` publishes PostgreSQL on `127.0.0.1:5432` only.
- `make bootstrap` warns when `.env` or `backend/.env` still uses a placeholder `JWT_SECRET`.
- [`SECURITY.md`](SECURITY.md) records these controls and the remaining application settings.

### 4.2 Already present in the application

These controls were reviewed and left in place:

- Passwords are hashed with Argon2.
- Login sets an HttpOnly `SameSite=Lax` cookie and does not return the access token in JSON.
- State-changing requests check that `Origin` matches `CORS_ORIGINS`.
- Local CORS allows both `http://localhost:5173` and `http://127.0.0.1:5173`, and the frontend calls the API on the same loopback host as the page.
- Role guards protect passenger and agent routes. Found-item APIs that include `private_marker` are agent-only.
- `LLM_API_KEY` is backend-only. Real mode requires an HTTPS base URL and a key.
- `.gitignore` already ignored real env files, `*.pem`, `*.key`, `secrets/`, and `credentials/`.

### 4.3 Remaining team-owned settings

These are configuration duties for local or later hosted use:

- Replace the example `JWT_SECRET` with a long random value.
- Change the local Postgres password in the untracked root `.env` on a shared machine.
- Set `AUTH_COOKIE_SECURE=true` when the API is served over HTTPS.
- Treat README seed accounts as demo credentials.
- Keep `LLM_MODE=mock` unless a backend-only provider key is supplied.
- Turn the frontend format check into a required CI step after Prettier drift on `develop` is fixed.

## 5. How a teammate uses this

1. Clone the repository and check out `develop` or this branch after it is merged.
2. Install Python 3.12+, Node.js 22+, npm, and Docker Desktop.
3. Run `make bootstrap`.
4. Create `backend/.venv`, install `backend/requirements-dev.txt`, then `make migrate` and `make seed`.
5. Start the API and the Vite app.
6. Before opening a pull request, run `make check-secrets` and the frontend/backend checks. GitHub Actions repeats those checks on the pull request.
7. After a reviewed merge to `main`, download the CD ZIP or run `make package` locally.

Do not commit `.env`, keys, `backend/.venv`, `frontend/node_modules`, or `dist-release/`.

## 6. Verification that was actually run

Results below are from this DevOps branch. They are not a substitute for filling `RESULTS.md`.

### 6.1 GitHub Actions on pull request 34

Pull request: `feature/devops-ci-cd` into `develop`.

After the Node 22 fix, the CI run for commit `1076cc2` completed successfully:

- Frontend checks: success
- Backend checks: success

Before the security commit was pushed, `origin/develop` was merged into this branch. That merge brought in the SQL-input regression tests from pull request 36. Local Ruff and the secret filename check still passed after the merge.

After the security and report commits were pushed, CI run [52959449176](https://github.com/zahrahaghjo/Rahyab/actions/runs/52959449176) completed successfully:

- Secret filename check: success
- Frontend checks: success
- Backend checks: success

The frontend format-check step still reported Prettier drift in 32 files. That step remains non-blocking, so the frontend job stayed green.

After the local-login origin fix, CI run [52982791469](https://github.com/zahrahaghjo/Rahyab/actions/runs/52982791469) completed successfully for commit `ae9ef01`:

- Secret filename check: success
- Frontend checks: success
- Backend checks: success

After the wait-script, packaging, and Makefile retest fixes, CI run [53009773797](https://github.com/zahrahaghjo/Rahyab/actions/runs/53009773797) completed successfully for commit `61956c5`:

- Secret filename check: success
- Frontend checks: success
- Backend checks: success

CD was not executed on GitHub from this branch, because CD runs on `main`, version tags, or a manual dispatch. `main` still has no workflows until this pull request is merged through `develop`.

### 6.2 Local checks after re-reading `main` and retesting this branch

These commands were run on 2026-12-31 on the DevOps checkout with Docker Postgres, local Python 3.13, and Node 24. `origin/main` had moved to `49b1ac4` (`Merge pull request #37 from zahrahaghjo/develop`). The application tree on `main` matched `develop`; this branch still contained only the DevOps commits on top of `develop`.

| Check | Result |
| --- | --- |
| `bash scripts/check-secrets.sh` on the real repository | passed |
| `make bootstrap` | kept existing env files, warned about the placeholder JWT secret, Postgres ready |
| `docker port rahyab-postgres` | `5432/tcp -> 127.0.0.1:5432` |
| Frontend lint, test, build | lint had 0 errors and 2 existing Fast Refresh warnings; 137 tests passed; build succeeded |
| Frontend `npm run format:check` | failed on existing Prettier drift in 32 files |
| Backend Ruff | passed |
| Backend `pytest -q tests backend/tests` with Postgres | 577 passed |
| `alembic upgrade head` and `python seed.py` | succeeded; seed reported 2 passengers, 2 agents, 3 vehicles, 4 trips, 5 cases, and 1 found-item report |
| API smoke on `127.0.0.1:8000` | `/health`, `/api/v1/health`, and `/docs` succeeded |
| Login from `Origin: http://localhost:5173` and `Origin: http://127.0.0.1:5173` | both returned 200, set an HttpOnly `SameSite=Lax` cookie, and omitted the token from JSON |
| Frontend on `http://localhost:5173` and `http://127.0.0.1:5173` | both returned 200 |
| `make reset-db` without `RESET_DB=1` | refused to delete the volume |
| `bash scripts/package-release.sh` | wrote the ZIP with 389 entries, including `.claude` and `.agents`; required `.env.example` files were present; real `.env`, `node_modules`, and `.venv` were absent |
| `bash scripts/wait-for-db.sh` after reading root `.env` | PostgreSQL ready |

Local backend checks used Python 3.13. GitHub CI uses Python 3.12. Local frontend checks used Node 24. GitHub CI uses Node 22.

## 7. Known limits

- There is no application Dockerfile and no remote environment. Compose runs PostgreSQL only; the API and Vite app run on the host.
- CD does not gate on CI success.
- Frontend format check is non-blocking in GitHub CI.
- `make backend-ci` does not set `TEST_DATABASE_URL` by itself. Export it when Postgres-only tests must run locally.
- GitHub-hosted CI was green for commit `61956c5` on pull request 34. Re-check Actions after later pushes.
- The pinned `actions/checkout` v4 commit still emits a GitHub annotation that the action targets Node 20 and is being forced onto Node 24. The job itself succeeded.

## 8. File index

| Path | Role |
| --- | --- |
| `.github/workflows/ci.yml` | Pull-request and branch CI |
| `.github/workflows/cd.yml` | Delivery ZIP workflow |
| `Makefile` | Local DevOps commands |
| `scripts/bootstrap.sh` | First-run env copy and database start |
| `scripts/wait-for-db.sh` | Database readiness wait |
| `scripts/reset-db.sh` | Guarded local database reset |
| `scripts/package-release.sh` | Delivery ZIP builder |
| `scripts/check-secrets.sh` | Secret filename scan |
| `docker-compose.yml` | PostgreSQL 16 on localhost |
| `.env.example`, `backend/.env.example`, `frontend/.env.example` | Safe local templates |
| `docs/CI_CD.md` | Short CI/CD operating notes |
| `docs/SECURITY.md` | Short security notes |
| `docs/DEVOPS.md` | This report |
