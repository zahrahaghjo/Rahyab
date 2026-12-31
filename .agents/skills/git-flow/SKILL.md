---
name: git-flow
description: Start every task in this repository by syncing develop and creating a task branch per docs/GIT_WORKFLOW.md. Use at the start of any user task prompt that changes code, docs, config, or tests, before editing any file, even when the user does not mention git or branches. Do not use for read-only questions, explanations, or code reviews with no edits.
---

# Git flow

Follow `docs/GIT_WORKFLOW.md`. Before editing files for a new task:

## 1. Sync develop

Check the working tree first:

```bash
git status --porcelain
```

If there are uncommitted changes, stop and list them. Ask the user to commit or stash them; do not stash or discard their work silently.

Check the current branch:

```bash
git branch --show-current
```

- On `main` or `develop`, continue to the pull.
- On an existing task branch for this same task, stay on it and skip to step 2 (do not create a second branch for follow-up prompts).
- On another branch with commits or unmerged work, tell the user and ask before switching.

Pull latest develop:

```bash
git fetch origin
git checkout develop
git pull --ff-only origin develop
```

If the fast-forward pull fails, local `develop` has diverged. Stop and report it; do not force or merge silently.

For `hotfix/` branches only, base on `main` instead (`git checkout main && git pull --ff-only origin main`); everything else branches from `develop`.

## 2. Create the task branch

Pick the prefix that matches the task:

| Prefix | Use for |
| --- | --- |
| `feature/` | New features and endpoints |
| `fix/` | Bug fixes |
| `hotfix/` | Critical production fixes (from `main`) |
| `refactor/` | Code restructuring |
| `docs/` | Documentation only |
| `test/` | Adding or updating tests |

Name it in lowercase kebab-case and keep it short, for example `feature/backend-auth` or `fix/chat-stream-cancel`. Describe the task, not the person or ticket number.

```bash
git checkout -b <prefix>/<name>
```

If the branch already exists locally or on `origin`, stop and ask whether to reuse it or choose a new name.

## 3. During and after the task

- Never commit directly to `main` or `develop`.
- Commit messages: `<type>: <description>` with `feat`, `fix`, `refactor`, `style`, `docs`, `test`, `chore`, `perf`, `build`, or `ci`.
- Before pushing, sync: `git fetch origin && git merge origin/develop`, then resolve conflicts.
- Push with `git push -u origin <branch>` and target the PR at `develop` (`main` for hotfixes), using the template in `docs/GIT_WORKFLOW.md`.
- Never commit `.env` files, secrets, virtual environments, or `node_modules`. Commit lock files and migrations. Update docs when APIs or config change.
- If the user asked only for local changes and did not ask to commit or push, leave the branch checked out and do not commit or push on their behalf.

## Report

Tell the user the branch you created (or reused) and that `develop` was pulled before the work started.
