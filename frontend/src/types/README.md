# types

This folder contains TypeScript types and interfaces that are genuinely shared across the application.

## Rules
- Keep feature-specific types inside their feature.
- API request and response types must follow API Contract v1, including `snake_case` API fields.
- If API field names need to be adapted for UI use, perform that transformation explicitly at an appropriate boundary.
- Avoid defining equivalent types in multiple files.

This folder is for shared type definitions, not runtime business logic.
