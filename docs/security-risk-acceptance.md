# Documented risk acceptance — braces #43 (CVE-2026-93687)

**Status: accepted, not fixed.** This PR contains no dependency change. It exists so that
alert #43 carries a written rationale instead of being silently skipped, and so
Dependabot keeps it visible until upstream ships a patch.

## The advisory

| | |
|---|---|
| Package | `braces@3.0.3` |
| Advisory | GHSA-vfj7-8cjw-p6xm / CVE-2026-93687 |
| Severity | high (CVSS 7.5) |
| `first_patched_version` | **null — no patched release exists** |
| Scope | development (`package-lock.json`) |
| Reachable via | `chokidar` (`~3.0.2`), `micromatch` (`^3.0.3`) ← tailwindcss |

> braces through 3.0.3 contains a stack overflow vulnerability in the recursive AST walkers
> that lack depth guards. Attackers can supply deeply nested brace patterns under the
> character limit to exhaust the call stack and terminate the Node.js process with an
> uncaught RangeError.

## Why this cannot be fixed

`braces@3.0.3` is the **latest published version** (verified via `npm view braces versions`).
There is no 3.0.4, no patched line, nothing to bump to. An `overrides` entry can only:

- point at 3.0.3 itself — no change, alert stays open, and the override is misleading noise;
- point at a version that does not exist — `npm ci` fails outright;
- point at an older 3.0.x with the same recursive walkers — same vulnerability class.

Forcing any of those trades a **high-severity alert** for a **silent unknown break** in
Tailwind's glob-matching, which is load-bearing for the CSS pipeline. That is a worse trade
than accepting the documented risk.

## Why the risk is acceptable here

**The exploit path is build-time, not runtime.**

- `braces` reaches this repo only through `chokidar` and `micromatch`, both of which
  tailwindcss depends on for file watching and glob expansion.
- `chokidar` runs in the **dev server / watcher**, not in the deployed application. It is
  not part of the production dependency graph, and no route handler imports it.
- Exploitation requires the attacker to **supply a brace pattern** to the glob matcher.
  Glob patterns in this repo are authored in `tailwind.config.js` by us, not derived from
  user input. There is no request path where a remote caller reaches `braces`.
- The failure mode is a `RangeError` that terminates the local build process — a crash,
  not code execution or data exposure. There is no confidentiality or integrity impact.

So the realistic worst case is: someone who can already edit this repository's config files
can crash a local build. That is not a meaningful threat model for a dev dependency.

## What would change this decision

- An upstream `braces` release with a depth guard in the recursive walkers, at which point
  this is a one-line override and the PR can be superseded.
- Evidence that a user-controllable string ever reaches a glob matcher, which would move
  this from "accepted" to "must fix by removing the transitive path".

## Verification

Nothing was changed, so there is nothing to verify. `git diff main...HEAD` is empty apart
from this file. The gates on `main` (`ad4d3fd`) are green.
---

# `effect` override (GHSA-7589-6fvf-x4pw), 2026-12-01

`prisma` → `@prisma/config` pins `effect` to an exact vulnerable version (6.19.x: `3.21.0`;
even Prisma 7.10.1 pins `3.20.0`), so a Prisma major upgrade does not fix the alert.
`package.json` `overrides` forces `effect@^3.22.5` (same major, patched). Only the Prisma CLI
config loader uses it (`prisma generate`, `prisma migrate deploy`); both are covered by CI and
the Docker entrypoint smoke test. Remove the override once Prisma ships a patched pin.
