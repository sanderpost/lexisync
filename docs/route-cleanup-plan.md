# Route Cleanup + Settings + Danger Zone Plan

Goals:
1. Remove /dashboard prefix: projects at /projects/:projectId, admin at /admin, settings at /settings.
2. Root `/` renders shell + login (if not authed) or dashboard (if authed).
3. Settings page: only Organization + Danger zone cards. Remove API keys section (now per-project). Menu item renamed "Settings".
4. Danger zone "Delete your account" → actually delete organization + all projects (not user account).
5. Update all internal links, redirects, nav, middleware, tests.

Slices:
1. Move app/dashboard/* to app/* (projects, admin, settings) + update imports.
2. Update navigation/links/redirects to new paths.
3. Root `/` conditional shell+login/dashboard.
4. Settings cleanup + danger-zone org deletion.
5. QA + tests + build.
Execute sequentially, one bot at a time.
