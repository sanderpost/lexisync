# LexiSync — UX Spec: Onboarding Copy & Label (Step 1)

> Scope: B1 copy side + m3 (minor). Owner: @ux spec, @developer implement. Fixes missing label, disabled-button guidance, and onboarding gate for seeded accounts (B1 is primarily @infra/@developer; copy side is here).

## 1. Route & placement
- Route: `/onboarding/1` ("Name your organization").
- Shown to new users; seeded accounts should skip (B1 fix: set `onboardingComplete: true` in seed).

## 2. Layout + wireframe
```
┌──────────────────────────────────────┐
│  Welcome to LexiSync                 │
│  Let's set up your organization.     │
│                                      │
│  Organization name *                 │
│  [________________________]          │
│  This name appears in your dashboard │
│  and on published CDN URLs.          │
│                                      │
│  [Continue]  (disabled until name)   │
└──────────────────────────────────────┘
```

## 3. Component decomposition
- Form: `<label htmlFor="org-name">` + `<input id="org-name">` + helper text + error.
- Continue button with disabled state + tooltip/helper.

## 4. Tokens & breakpoints
- Standard form styling (`slate-*` until token migration). Input: `border-slate-300 focus:ring-sky-600`.

## 5. States
- Empty input: Continue disabled, helper text "Enter a name to continue."
- Valid input: Continue enabled.
- Error (duplicate name, invalid chars): inline error below input, `aria-describedby`.
- Submitting: spinner + "Creating…", button disabled.

## 6. Interaction & keyboard
- Enter submits when valid. Tab order: input → Continue.
- Disabled button: `aria-disabled="true"`, tooltip "Enter an organization name to continue."

## 7. State persistence
- N/A (one-time onboarding).

## 8. Accessibility
- Visible `<label>` (not placeholder-only). Placeholder is example only ("Acme Inc.").
- Helper text associated via `aria-describedby`.
- Error associated via `aria-describedby` + `aria-invalid="true"`.
- Disabled button has `aria-disabled` + tooltip (not just opacity).

**Project name input (when present in the same flow):** same pattern — visible `<label>`, helper text via `aria-describedby`, error via `aria-describedby` + `aria-invalid`. Do not leave it placeholder-only.

## 9. Copy keys
- `onboarding.welcome` = "Welcome to LexiSync"
- `onboarding.subtitle` = "Let's set up your organization."
- `onboarding.orgNameLabel` = "Organization name"
- `onboarding.orgNamePlaceholder` = "Acme Inc."
- `onboarding.orgNameHelper` = "This name appears in your dashboard and on published CDN URLs."
- `onboarding.projectNameLabel` = "Project name"
- `onboarding.projectNameHelper` = "Used to identify this project in the dashboard."
- `onboarding.continue` = "Continue"
- `onboarding.continueDisabledHint` = "Enter an organization name to continue."
- `onboarding.creating` = "Creating…"

## 10. data-testid
- `onboarding-org-name-input`, `onboarding-continue-button`, `onboarding-helper-text`, `onboarding-error`.

## 11. Security/permissions
- Org name sanitized server-side (no XSS in dashboard). Rate-limit creation.

## 12. Implementation notes
- B1 (seed script) is @infra/@developer: set `onboardingComplete: true, onboardingStep: 4` in `prisma.organization.create`. This spec covers the copy/label side only.
- @qa verifies: label present, disabled guidance visible, axe passes.