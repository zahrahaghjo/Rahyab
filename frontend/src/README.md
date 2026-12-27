# src

This folder contains the main React application source code.

## Folder Responsibilities
- `app`: Redux store setup, typed hooks, and global providers
- `api`: RTK Query base API configuration and endpoint definitions
- `assets`: Static assets such as images, icons, and fonts
- `components`: Reusable components that are independent of specific features
- `features`: The product's main feature modules
- `pages`: Route-level page components
- `routes`: Route definitions and route guards
- `hooks`: Generic hooks that are not feature-specific
- `types`: Shared TypeScript types
- `utils`: Generic utility functions
- `tests`: Global test setup and shared test utilities

## Important Rule
If code belongs to only one feature, keep it inside that feature—even if it might be reused elsewhere in the future.
