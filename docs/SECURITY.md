# Security notes

RahYab is a public bootcamp repository. These notes cover the DevOps controls on this branch and the remaining application risks the team still owns.

## Repository and delivery

- Real `.env` files, private keys, virtualenvs, and `node_modules` stay out of Git. `.gitignore` already ignores them.
- `scripts/check-secrets.sh` fails CI and CD if those secret filenames are tracked.
- `scripts/package-release.sh` excludes secret files, then fails if the staged tree or ZIP still contains them. Example files such as `.env.example` stay in the delivery ZIP.
- GitHub Actions workflows use `permissions: contents: read`, do not persist checkout credentials, and pin official actions to commit SHAs.

## Local database

- `docker-compose.yml` publishes PostgreSQL on `127.0.0.1:5432` only. The database is reachable from this machine, not from the local network.
- The Compose default password is a local placeholder. Change `POSTGRES_PASSWORD` in the untracked root `.env` before using a shared machine.
- `RESET_DB=1 make reset-db` deletes the local volume. It refuses to run without that flag.

## Application settings

- Keep `LLM_MODE=mock` for local work, CI, and delivery unless a backend-only `LLM_API_KEY` is supplied. The key must never go in frontend env files.
- Login uses an HttpOnly `SameSite=Lax` cookie. State-changing requests also check that `Origin` matches `CORS_ORIGINS`.
- Local `CORS_ORIGINS` includes both `http://localhost:5173` and `http://127.0.0.1:5173`. The frontend calls the API on the same loopback host as the page, so login cookies stay on that host.
- Set `AUTH_COOKIE_SECURE=true` when the API is served over HTTPS.
- Replace the example `JWT_SECRET` with a long random value. `make bootstrap` warns when a copied env file still has the placeholder.
- Seed accounts and passwords in the README are demo credentials for local evaluation only.

## CI secrets

CI uses disposable values such as `JWT_SECRET=ci-only-secret-not-for-production` and a throwaway Postgres password. Those values are for GitHub-hosted runners only.
