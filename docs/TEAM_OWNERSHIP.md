# Team ownership

This is a proposed responsibility split; replace member numbers with names and confirm assignments as a team.

| Member | Backend | Frontend/shared |
|---|---|---|
| 1 Lead | Architecture, config, DB integration, migrations, reviews | Repo setup, integration, release |
| 2 | auth, trips, cases | Coordinate API integration |
| 3 | chat, messages, internal notes, SSE | Coordinate stream behavior |
| 4 | found_items, reports, matches, merge, reservations | Coordinate API integration |
| 5 | AI provider/mock, prompts, summaries, token estimation | Coordinate AI UX and metrics |
| 6 | - | React pages, components, API integration, UX, drafts and revision handling |

## Shared responsibilities

- Lead owns contract/ERD arbitration, shared models, migration integration, and cross-module transaction review.
- Every feature owner updates its API/schema documentation and adds acceptance coverage for critical behavior.
- Frontend and backend owners agree request/response schemas before parallel implementation.
- Cross-module changes (especially handover, case closure, report merge, and stream cancellation) require coordination between the affected owners.

Rules: feature branches + PRs; no unilateral contract changes; coordinate shared models and migrations with lead; do not edit another member's module without coordination; never commit secrets, `.env`, virtualenvs or `node_modules`.
