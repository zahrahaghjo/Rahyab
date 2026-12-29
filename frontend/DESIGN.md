# Design System & UI Guidelines

**Project:** Rahyab  
**Document:** Design System Guidelines  
**Status:** Initial Baseline  
**Audience:** Frontend Developers & UI/UX Designers

---

## 1. Purpose

This document defines the visual design principles, styling conventions, component standards, and UI development guidelines for the Rahyab frontend application.

All frontend developers must follow these guidelines to ensure:

- Consistent user experience across the application.
- Reusable and maintainable UI components.
- Consistent spacing, typography, and colors.
- Responsive layouts across different screen sizes.
- Accessible and predictable interactions.
- Reduced duplication of styling logic.

This document is the shared reference for UI implementation across all features.

---

## 2. Technology Stack

The frontend uses the following technologies:

| Technology          | Responsibility         |
| ------------------- | ---------------------- |
| React               | UI development         |
| TypeScript          | Type safety            |
| Tailwind CSS v4     | Utility-first styling  |
| MUI (if applicable) | Complex UI components  |
| React Router        | Application navigation |

### Styling Strategy

Tailwind CSS is the primary styling solution.

MUI can be used when a complex, feature-rich component is required, such as:

- Dialogs and Modals
- Data Grids
- Advanced Form Controls
- Date Pickers
- Complex Select Components

Avoid introducing additional styling libraries without team agreement.

---

## 3. Design Principles

All UI implementations should follow these principles:

### 3.1 Consistency

- Use shared design tokens.
- Follow consistent spacing and typography rules.
- Reuse existing components instead of creating duplicates.

### 3.2 Reusability

- Build reusable components for frequently used UI patterns.
- Keep feature-specific components inside their respective feature directories.
- Keep shared components independent of business logic.

### 3.3 Simplicity

- Prefer simple layouts and predictable interactions.
- Avoid unnecessary visual complexity.
- Avoid excessive custom CSS.

### 3.4 Accessibility

- Use semantic HTML elements.
- Ensure sufficient color contrast.
- Provide accessible labels for form controls.
- Support keyboard navigation.
- Never rely only on color to communicate status.

### 3.5 Responsiveness

- Every page must support desktop, tablet, and mobile layouts.
- Avoid fixed widths unless there is a specific design requirement.
- Prefer flexible layouts using Flexbox and Grid.

---

## 4. Design Tokens

Design tokens are centralized values used throughout the application.

Do not introduce arbitrary colors, spacing values, or typography styles when an existing token can be reused.

### 4.1 Colors

The following values are initial placeholders. Final colors should be aligned with the approved UI/UX design.

| Token          | Purpose                        |
| -------------- | ------------------------------ |
| Primary        | Main brand color               |
| Secondary      | Secondary brand color          |
| Background     | Main application background    |
| Surface        | Cards, panels, and containers  |
| Text Primary   | Main content text              |
| Text Secondary | Supporting text                |
| Border         | Dividers and component borders |
| Success        | Successful operations          |
| Warning        | Warnings                       |
| Error          | Errors and validation failures |
| Info           | Informational messages         |

### 4.2 Typography

Use a consistent typography scale.

| Token     | Usage                     |
| --------- | ------------------------- |
| text-xs   | Small labels and metadata |
| text-sm   | Secondary text            |
| text-base | Default body text         |
| text-lg   | Emphasized body text      |
| text-xl   | Small section headings    |
| text-2xl  | Page section headings     |
| text-3xl  | Main page headings        |

Typography should prioritize readability and visual hierarchy.

### 4.2.1 Implemented Theme Tokens

The foundation implements the placeholder tokens above in `src/styles.css` as Tailwind v4 theme variables:

- Colors: `--color-brand`, `--color-brand-strong`, `--color-brand-deep`, `--color-brand-darker`, `--color-brand-soft`, `--color-brand-tint`, `--color-page`, `--color-surface`, `--color-ink`, `--color-muted`, `--color-line`
- Fonts: `IRANSansXV` (Persian UI, `--font-sans`), `Montserrat` (Latin codes/numerals, `--font-latin` / `--font-mono`) loaded from `src/assets/fonts/`
- Shadows: `--shadow-card`, `--shadow-card-hover`, `--shadow-glow`

### 4.3 Spacing

Use Tailwind's spacing scale consistently.

Recommended values:

| Utility     | Usage                      |
| ----------- | -------------------------- |
| p-2 / gap-2 | Compact elements           |
| p-3 / gap-3 | Small components           |
| p-4 / gap-4 | Standard component spacing |
| p-6 / gap-6 | Cards and sections         |
| p-8 / gap-8 | Major layout sections      |

### 4.4 Border Radius

Use consistent border-radius utilities.

- `rounded-sm`: Small controls.
- `rounded-md`: Inputs and buttons.
- `rounded-lg`: Cards and panels.
- `rounded-xl`: Larger containers.

---

## 5. Responsive Design

Use Tailwind's default responsive breakpoints unless the design requires otherwise.

| Breakpoint | Minimum Width | Target        |
| ---------- | ------------: | ------------- |
| sm         |         640px | Small devices |
| md         |         768px | Tablets       |
| lg         |        1024px | Laptops       |
| xl         |        1280px | Desktops      |
| 2xl        |        1536px | Large screens |

### Guidelines

- Follow a mobile-first approach.
- Use responsive utilities instead of separate duplicated components.
- Prevent horizontal overflow.
- Ensure forms and tables remain usable on smaller screens.
- Test layouts at different viewport sizes.

Example:

```tsx
<div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
  {/* Content */}
</div>
```

---

## 6. Component Guidelines

### 6.1 Shared Components

Reusable UI components belong in the shared component directory.

Examples:

- Button
- Input
- Select
- Modal
- Card
- Badge
- Spinner
- EmptyState
- ErrorState
- Pagination

Shared components must:

- Have clear and predictable APIs.
- Support TypeScript props.
- Avoid feature-specific business logic.
- Support customization through props when necessary.
- Have consistent visual behavior.

### 6.2 Feature Components

Feature-specific components must remain inside their corresponding feature directories.

Do not move components into the shared directory unless they are genuinely reusable.

### 6.3 Component Structure

Example:

```tsx
interface ButtonProps {
  children: React.ReactNode;
  variant?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
  onClick?: () => void;
}

export function Button({
  children,
  variant = 'primary',
  disabled = false,
  onClick,
}: ButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="rounded-md px-4 py-2"
    >
      {children}
    </button>
  );
}
```

---

## 7. Tailwind CSS Conventions

### 7.1 General Rules

- Use Tailwind utility classes for standard styling.
- Avoid unnecessary custom CSS.
- Avoid inline styles unless values are dynamic.
- Extract repeated styling into reusable components.
- Keep class names readable.
- Avoid excessively long class strings when a reusable component is more appropriate.

### 7.2 Conditional Classes

Use a consistent approach for conditional styling.

Example:

```tsx
<button
  className={`
    rounded-md px-4 py-2
    ${isActive ? 'bg-primary text-white' : 'bg-gray-100 text-gray-700'}
  `}
>
  Continue
</button>
```

For more complex conditions, use a shared utility such as `clsx` or `tailwind-merge` when approved by the team.

### 7.3 Avoid

```tsx
<div style={{ marginTop: '20px', padding: '16px' }}>
```

Prefer:

```tsx
<div className="mt-5 p-4">
```

---

## 8. Forms & Validation

All forms should follow consistent UI and interaction patterns.

Requirements:

- Every input must have an accessible label.
- Required fields must be clearly identified.
- Validation errors must appear near the relevant field.
- Loading states must prevent duplicate submissions.
- Submit buttons must communicate their loading and disabled states.
- Error messages should be clear and actionable.

Example states:

- Default
- Focus
- Disabled
- Error
- Success

Frontend validation improves user experience, but backend validation remains authoritative.

---

## 9. UI States

Every data-driven component must account for the following states:

| State    | Expected Behavior                       |
| -------- | --------------------------------------- |
| Loading  | Display a loading indicator or skeleton |
| Success  | Display the requested content           |
| Empty    | Display an appropriate empty state      |
| Error    | Display a meaningful error message      |
| Disabled | Prevent unavailable interactions        |

Never leave a page blank while waiting for API responses.

---

## 10. MUI & Tailwind Integration

When using MUI and Tailwind together:

- Tailwind should handle general layout and spacing.
- MUI should handle complex interactive components.
- Avoid styling the same component independently through both systems.
- Avoid conflicting CSS resets.
- Keep MUI theme configuration centralized.
- Use consistent typography and colors across both systems.

Do not use Tailwind Preflight unless the team has explicitly decided to enable it alongside MUI.

---

## 11. Icons & Assets

- Use a consistent icon library.
- Prefer the existing icon library over introducing new dependencies.
- Keep icon sizes consistent.
- Use meaningful alternative text for informative images.
- Avoid using emojis as replacements for application icons.
- Store shared assets in the appropriate shared assets directory.

---

## 12. Accessibility Checklist

Before considering a UI component complete:

- [ ] Semantic HTML is used.
- [ ] Interactive elements are keyboard accessible.
- [ ] Form inputs have accessible labels.
- [ ] Focus states are visible.
- [ ] Color contrast is sufficient.
- [ ] Buttons have meaningful labels.
- [ ] Images have appropriate alt attributes.
- [ ] Errors are communicated clearly.
- [ ] Disabled states are implemented correctly.

---

## 13. File Organization

Follow the existing Feature-Based architecture.

Suggested responsibility boundaries:

```text
src/
├── app/
├── api/
├── components/
│   └── shared/
├── features/
│   └── feature-name/
│       ├── components/
│       ├── hooks/
│       ├── pages/
│       └── types/
├── assets/
├── styles/
└── main.tsx
```

Responsibilities:

- `components/shared`: Reusable UI components.
- `features`: Feature-specific UI and business logic.
- `styles`: Global styles and centralized styling configuration.
- `assets`: Shared images, icons, and static assets.

Do not create a new styling architecture that conflicts with the existing project structure.

---

## 14. Definition of Done — UI Tasks

A UI task is considered complete only when:

- [ ] The implementation follows this document.
- [ ] Existing shared components have been reused where appropriate.
- [ ] Responsive behavior has been verified.
- [ ] Loading, empty, and error states have been handled.
- [ ] Accessibility requirements have been considered.
- [ ] No unnecessary CSS duplication has been introduced.
- [ ] TypeScript checks pass.
- [ ] Lint and formatting checks pass.
- [ ] The implementation has been reviewed.

---

## 15. Team Rules

1. Do not introduce new UI libraries without team approval.
2. Do not duplicate existing shared components.
3. Do not modify global styles without understanding their impact.
4. Do not introduce arbitrary design tokens without agreement.
5. Keep feature-specific styling close to its feature.
6. Maintain consistency across all pages.
7. Update this document when the team's design decisions change.

---

**Final Note**

This document establishes the initial UI development standards for Rahyab.

As the project evolves and the final UI/UX specifications become available, design tokens, component standards, and visual guidelines should be updated to reflect the approved design system.
