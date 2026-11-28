# T-203 — UI/UX design compliance audit

- Agent role: `ui-ux-designer`
- Status: done; design sign-off withheld (`needs_review`)
- Scope: all user-facing web surfaces, sidebar/navigation, tokens, typography, motion, charts, accessibility
- Mode: READ-ONLY, no lease, no edits

## Summary
Token scaffold exists (`@theme inline` + OKLCH dark tokens), but implementation uses three competing design languages. Measured: 27 files with raw hex, 1,420 standard color-utility usages, 227 sub-12px text usages, 122 fast/aggressive motion usages, 0 reduced-motion references, 0 `rounded-4xl` usages, 292 tight gaps vs 28 `gap-6/8`. Sign-off withheld until P0 items are fixed and re-reviewed.

## Evidence (file:line)
- Theme: `apps/web/app/layout.tsx:44` hardcodes `dark`; `app/Provider.tsx:11-16` uses `defaultTheme="system"`; `components/ModeToggle.tsx:15` never imported; `globals.css:5` descendant-scoped dark variant.
- Motion: `app/(auth)/auth/page.tsx:17-58`, `globals.css:204-229`, `components/dashboard/Dashboard.tsx:116-127`, `components/landing/SceneView.tsx:64-72`; zero `prefers-reduced-motion` matches.
- Tokens: `globals.css:90-92,190-201,232-234,236-249,252-254,273-278,297-403`; `shell-header.tsx:24-58`; `DashboardChart.tsx:16-18,52,80-135`; `status-indicator.tsx:16-23,54-69`.
- Sidebar: `components/sidebar/Sidebar.tsx:1-200` unused demo scaffold; `app-sidebar.tsx:66-138,162-178,190-196` mock teams/projects, dead `#` nav, hardcoded `isActive`.
- Keyboard/focus: `nav-routes.tsx:37-38`, `WorkflowCard.tsx:26-31,36,41,46-72,97-106`, `ui/input.tsx:12`, `nav-workspace.tsx:66`.
- Duplicate DOM id `hide-scrollbar`: `app/layout.tsx:42`, `ui/sidebar.tsx:172,187,382,454`, `ui/json-viewer.tsx:483,689,745,911,933`, `globals.css:256-266`.
- Geometry: `globals.css:58` `--radius: 0.625rem`; `ui/card.tsx:10`, `ui/button.tsx:8,25-30`.
- Charts: `DashboardChart.tsx:16-18,52,72,148,152` raw hex, 800px min width, 9px legend, no sr-only table.
- Controls/copy: `AuthForm.tsx:56,95,114-115`; `nav-user.tsx:57,90-112`; `NavigationOverlay.tsx:57-89`; `team-switcher.tsx:48,76`; `shell-header.tsx:21,36-59`.
- Missing boundaries: no `error.tsx`, `loading.tsx`, `not-found.tsx` under `apps/web/app/**`.

## Commands and exact outcomes
- `grep -rlE '#[0-9a-fA-F]{3,8}' apps/web/{app,components,providers}` → 27 files.
- `(bg|text|border)-(neutral|slate|white|black|emerald|red|indigo|zinc)` → 1,420 usages.
- `text-[9-11px]` → 227 usages; `duration-200|300|400|animate-pulse|ping` → 122; reduced-motion → 0.
- `rounded-*` counts: md 109, lg 86, xl 82, 2xl 39, 3xl 12, 4xl 0; gap-2/3/4 292 vs gap-6/8 28.
- `rg` unavailable; used `grep`. `wc -l` over UI files → 8,788 lines.

## Acceptance
Audit complete with file:line evidence; sign-off explicitly withheld; P0 corrections listed.

## Findings, risks, open questions
P0: light mode structurally unreachable (user has since chosen to add light tokens), no reduced-motion support, token system not authoritative, two sidebar systems with demo data, keyboard/focus failures, duplicate DOM ids, geometry violates radii.
P1: motion timing/easing, charts not production-grade, typography hierarchy, bento spacing, solid color blocks vs glow, responsive hard-coding, cross-page inconsistency, inert controls, breadcrumb UUIDs, sub-44px touch targets.
Open: no `modules/**` feature packages exist; task ID collision resolved by coordinator using T-203.

## Pre-existing errors
Duplicated `@apply` in `globals.css:130-138`; duplicate `.text-silver-gradient` at `:190-201,245-249`; dead `tailwind.config.ts`; create-next-app metadata at `layout.tsx:25-28`; 10px toast radius.

## Changes / commit
No changes made; nothing to commit.

## Next safe action
Lease token foundation and reduced-motion/theme tasks separately; return implementation to UI/UX for visual and accessibility re-review before sign-off.
