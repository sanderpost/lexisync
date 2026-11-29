# LexiSync — UX Fix Spec: Sidebar Slide/Jitter on Navigation

> Problem: when rail is pinned, navigating between menu items makes the sidebar slide in/out.

## Root cause
- `DashboardShell` is rendered per-page, not in `app/dashboard/layout.tsx`. Each navigation remounts it.
- `pinned` state initializes to `false`, then a `useEffect` reads `lx-rail-pinned` from localStorage and sets `true` after mount. The rail starts collapsed (48px) and animates to expanded (224px) on every route change → visible slide.
- The `transition-[width] duration-200` makes the post-mount flip animated.

## Fix spec (concrete)

### A. Persist shell across routes (preferred)
- Move `<DashboardShell>` into `app/dashboard/layout.tsx` so it wraps all dashboard routes and does not remount on navigation.
- Layout becomes:
  ```tsx
  export default function DashboardLayout({ children }) {
    // fetch org/plan/user on server or via existing provider; pass props
    return <DashboardShell ...>{children}</DashboardShell>;
  }
  ```
- Pages that currently render DashboardShell should render only their content. Remove duplicate shell from page components.
- This also fixes state reset for mobileOpen/pinned/hovered and keeps scroll position.

### B. Lazy init pinned (defense in depth)
- Change:
  ```ts
  const [pinned, setPinned] = useState(false);
  useEffect(() => { try { if (localStorage.getItem('lx-rail-pinned') === '1') setPinned(true); } catch {} }, []);
  ```
  to:
  ```ts
  const [pinned, setPinned] = useState(() => {
    try { return window.localStorage.getItem('lx-rail-pinned') === '1'; } catch { return false; }
  });
  ```
  (Guard for SSR: `typeof window === 'undefined' ? false : ...`.)
- Remove the read useEffect; keep the write useEffect.

### C. Transition gating
- Apply width transition only for hover-driven expand, not for pinned or initial:
  - Option 1: `transition-[width] duration-200 ease-out motion-safe:` on aside, but disable when pinned by conditionally adding `transition-none` when `pinned` (pinned state is stable, no animation needed).
  - Simpler: keep transition but ensure no post-mount state flip (A+B). With lazy init + layout persistence, expanded is correct on first render, so no animation on mount.
- Also gate behind `motion-reduce:transition-none` (Tailwind `motion-reduce:`) for reduced motion.

### D. Hover behavior refinement
- When pinned, disable hover expand logic entirely (already expanded). Ensure `onMouseEnter/Leave` no-ops if pinned to avoid state churn:
  ```ts
  onMouseEnter={() => { if (!pinned) setHovered(true); }}
  onMouseLeave={() => { if (!pinned) setHovered(false); }}
  ```
- This prevents hover state toggling width class during navigation even if mouse leaves.

### E. CSS specifics
- Aside:
  ```
  className={`sticky top-0 hidden h-svh shrink-0 overflow-hidden border-r ... md:block ${
    expanded ? 'w-56' : 'w-12'
  } ${pinned ? '' : 'transition-[width] duration-200 ease-out motion-safe:transition-[width]'}`}
  ```
  Actually use `transition-none` when pinned.
- Add `will-change-[width]` only while transitioning (optional).

### F. Testing
- Manual: pin rail, click 5 nav items rapidly → no slide.
- Add data-testid already; QA can add Playwright check: rail width stays 224px across navigation.
- Typecheck + build green.

## Implementation notes
- Prefer A (layout move) as primary fix; B+C+D as defense. Doing only B may still remount on navigation if shell is per-page, causing other state resets (mobileOpen etc.), so A is important.
- Check all pages rendering DashboardShell; consolidate.
- Keep mobile drawer behavior unchanged.
