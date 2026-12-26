# Team ownership
| Member | Backend | Frontend/shared |
|---|---|---|
| 1 Lead | Architecture, config, DB integration, migrations, reviews | Repo setup, integration, release |
| 2 | auth, trips, cases | Coordinate API integration |
| 3 | chat, messages, internal notes, SSE | Coordinate stream behavior |
| 4 | found_items, matches, reservations | Coordinate API integration |
| 5 | AI provider, prompts, model integration | — |
| 6 | — | React pages, components, API integration, UX |

Rules: feature branches + PRs; no unilateral contract changes; coordinate shared models and migrations with lead; do not edit another member's module without coordination; never commit secrets, `.env`, virtualenvs or `node_modules`.
