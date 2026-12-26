# Git Workflow & Contribution Guidelines

## 1. Purpose

This document defines the Git workflow and contribution rules for all team members working on this project.

Our goals are to:

- Prevent conflicts between team members.
- Maintain a clean and stable codebase.
- Ensure consistent development practices.
- Review code before merging changes.
- Support parallel Frontend and Backend development.

## 2. Branch Strategy

We use a branch-based workflow with two main branches:

```text
main
  |
  └── develop
        |
        ├── feature/frontend-auth
        ├── feature/frontend-dashboard
        ├── feature/backend-auth
        ├── feature/backend-chat
        |
        ├── fix/frontend-login
        └── fix/backend-token
```

### Main Branches

| Branch    | Description                                      |
| --------- | ------------------------------------------------ |
| `main`    | Production-ready and stable code.                |
| `develop` | Main integration branch for ongoing development. |

### Supporting Branches

| Prefix      | Purpose                   | Example                  |
| ----------- | ------------------------- | ------------------------ |
| `feature/`  | New features              | `feature/backend-auth`   |
| `fix/`      | Bug fixes                 | `fix/frontend-login`     |
| `hotfix/`   | Critical production fixes | `hotfix/login-crash`     |
| `refactor/` | Code improvements         | `refactor/api-client`    |
| `docs/`     | Documentation updates     | `docs/api-documentation` |
| `test/`     | Adding or updating tests  | `test/auth-tests`        |

## 3. Initial Setup

Clone the repository:

```bash
git clone <REPOSITORY_URL>
cd <PROJECT_NAME>
```

Switch to the develop branch:

```bash
git checkout develop
git pull origin develop
```

## 4. Creating a Feature Branch

Create a separate branch for every task.

```bash
git checkout -b feature/backend-auth
```

Examples:

```bash
feature/frontend-login
feature/frontend-dashboard
feature/backend-registration
feature/backend-chat-history
```

**Rules:**

- Each branch must focus on one specific task.
- Never develop directly on `main` or `develop`.
- Use clear and descriptive branch names.

## 5. Commit Message Convention

All commit messages must follow this format:

```text
<type>: <description>
```

### Commit Types

| Type       | Description                    |
| ---------- | ------------------------------ |
| `feat`     | New feature                    |
| `fix`      | Bug fix                        |
| `refactor` | Code restructuring             |
| `style`    | Formatting and styling changes |
| `docs`     | Documentation changes          |
| `test`     | Adding or updating tests       |
| `chore`    | Maintenance and configuration  |
| `perf`     | Performance improvements       |
| `build`    | Build system changes           |
| `ci`       | CI/CD configuration changes    |

### Examples

```bash
git commit -m "feat: implement user authentication"

git commit -m "fix: handle invalid access token"

git commit -m "refactor: improve chat service structure"

git commit -m "docs: update API documentation"

git commit -m "test: add authentication unit tests"
```

## 6. Keeping Your Branch Updated

Before pushing changes or creating a Pull Request, synchronize your branch with the latest develop branch:

```bash
git fetch origin

git merge origin/develop
```

Resolve any merge conflicts before proceeding.

## 7. Pushing Changes

After completing your task:

```bash
git add .

git commit -m "feat: implement user authentication"

git push -u origin feature/backend-auth
```

## 8. Pull Request (PR) Process

After pushing your branch, create a Pull Request on GitHub.

### Pull Request Rules

- Source branch: Your feature branch.
- Target branch: `develop`.
- Use a clear and descriptive PR title.
- Explain the changes in the PR description.
- Include screenshots or API examples when relevant.
- Ensure all relevant tests pass.
- At least one team member must review the changes.

### Pull Request Template

```markdown
## Description

Brief description of the changes.

## Related Task

Task ID: #

## Changes

-
-
-

## Testing

- [ ] Tests passed
- [ ] No lint errors
- [ ] No TypeScript errors (Frontend)
- [ ] No runtime errors

## Checklist

- [ ] Code follows project conventions
- [ ] No environment secrets committed
- [ ] API contract is respected
- [ ] Documentation updated if needed
```

## 9. Merge Rules

- Direct pushes to `main` are not allowed.
- Direct pushes to `develop` are discouraged.
- All feature branches must be merged through Pull Requests.
- Pull Requests must be reviewed before merging.
- Feature branches should be deleted after successful merging.
- Conflicts must be resolved before merging.

## 10. Release Process

When the develop branch is stable and ready for release:

```text
develop → main
```

Create a release tag:

```bash
git checkout main
git pull origin main

git tag -a v1.0.0 -m "Release v1.0.0"

git push origin v1.0.0
```

Use semantic versioning:

- `MAJOR`: Breaking changes.
- `MINOR`: New backward-compatible features.
- `PATCH`: Backward-compatible bug fixes.

## 11. Hotfix Process

For critical production issues:

Create a hotfix branch from main:

```bash
git checkout main
git pull origin main

git checkout -b hotfix/login-crash
```

After fixing and testing:

```bash
git add .
git commit -m "fix: resolve critical login issue"

git push -u origin hotfix/login-crash
```

Create a Pull Request targeting `main`.

After merging, make sure the fix is also integrated into `develop`.

## 12. Important Team Rules

1. Always pull the latest changes before starting a new task.
2. Create a separate branch for every task.
3. Keep commits small and meaningful.
4. Never commit `.env` files or sensitive information.
5. Always commit dependency lock files and database migrations.
6. Never merge unreviewed code into `main`.
7. Follow the shared Frontend and Backend API contract.
8. Avoid force-pushing to shared or protected branches.
9. Communicate breaking changes with other team members.
10. Keep documentation updated when changing APIs or project configuration.

---

## 13. Recommended Git Commands

| Command                          | Purpose                   |
| -------------------------------- | ------------------------- |
| `git status`                     | Check working tree status |
| `git branch`                     | List local branches       |
| `git branch -a`                  | List all branches         |
| `git fetch origin`               | Fetch remote changes      |
| `git pull origin develop`        | Update develop            |
| `git checkout develop`           | Switch to develop         |
| `git checkout -b feature/name`   | Create a new branch       |
| `git add .`                      | Stage changes             |
| `git commit -m "message"`        | Create a commit           |
| `git push -u origin branch-name` | Push a new branch         |
| `git log --oneline`              | View commit history       |

---

**Happy Coding!**

Let's keep the code clean, the workflow consistent, and the collaboration smooth.
