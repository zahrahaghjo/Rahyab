# components

This folder contains reusable UI components that are independent of any specific feature.

## Suggested Structure
- `common`: Generic UI elements such as Button, Modal, Input, Loader, and EmptyState
- `layout`: Layout components such as Header, Sidebar, MainLayout, and Footer

## When Is a Component Shared?
A component belongs here when it is independent of feature-specific business logic and can reasonably be reused across multiple parts of the product.

## Rules
- Shared components must not depend directly on feature endpoints or domain logic.
- Prefer props and composition to tightly coupled implementations.
- If a component is used by only one feature, keep it inside that feature.
