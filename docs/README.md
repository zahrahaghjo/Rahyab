# Project documentation

Read these documents in this order when starting work:

1. `PROJECT_BRIEF.md` — project scope and acceptance goals.
2. `REQUIREMENTS_MATRIX.md` — traceability to the supplied 19-page brief.
3. `API_CONTRACT.md` — shared HTTP and SSE contract; proposed behavior is marked as such.
4. `ERD.md` — current database model and intended domain relationships.
5. `ARCHITECTURE.md` and `MODULE_MAP.md` — application boundaries and ownership.
6. `CONCURRENCY_AND_IDEMPOTENCY.md` — critical transactional rules.
7. `BACKLOG.md` and `TEST_PLAN.md` — implementation tasks and acceptance scenarios.
8. `TEAM_OWNERSHIP.md` and `GIT_WORKFLOW.md` — collaboration rules.
9. `CI_CD.md` — GitHub Actions, local DevOps commands, and delivery ZIP packaging.
10. `SECURITY.md` — repository, CI, database, and delivery security notes.
11. `DEVOPS.md` — full DevOps report covering setup, CI/CD, packaging, security, and verified checks.

`INTEGRATION_CHECKLIST.md` tracks integration readiness. Root `RESULTS.md` is the required delivery report; it must contain actual outcomes only and must not mark unrun tests as passed.

These documents describe the intended project, not proof that a feature is implemented. Check the source and mark implementation status explicitly when updating them.

