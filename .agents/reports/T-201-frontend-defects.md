# T-201 — Frontend defect inventory

- Agent role: `explore`
- Status: done (read-only static analysis; no browser session)
- Scope: `apps/web` routes, providers, hooks, workflow stores, navigation/sidebar, landing scene, dashboard, editor, styling tokens
- Mode: READ-ONLY, no lease, no edits

## Summary
16 defect groups confirmed. Highest impact: broken auth-provider routing, missing redirect targets, no-op integration/vault controls, broken landing transitions/CTA, duplicate editor state/provider ownership, undebounced draft persistence, and pervasive design-token violations.

## Evidence (file:line)
- `apps/web/components/auth/AuthForm.tsx:13-28,55-75` — provider ignored; Google wired to GitHub handler.
- `apps/web/providers/AuthProvider.tsx:79` → `/sign-in`; `apps/web/app/auth/callback/route.ts:30` → `/auth/auth-code-error`; no matching route files found.
- `apps/web/app/(root)/dashboard/(settings)/settings/integrations/page.tsx:26-57,187-200,277-281,309-311` — mock connections, no-op controls, missing `/api/auth/*`.
- `apps/web/app/(root)/dashboard/(settings)/settings/vault/page.tsx:69,83-89,264-267` — hardcoded secret, no copy handler, empty delete dialog.
- `apps/web/components/navigation/nav-main.tsx:47-63`, `nav-workspace.tsx:50-62`, `nav-user.tsx:52-58,90-112`, `app-sidebar.tsx:146` — dead links, raw `<a>`, nested button, missing `/settings`; `components/sidebar/Sidebar.tsx` duplicate scaffold.
- `apps/web/hooks/landing/useSceneRuntime.tsx:27-90,126-140`, `components/landing/SceneView.tsx:19-62`, `NavigationOverlay.tsx:57-58,89-90` — unreachable branches, wrong backward transition, unused cleanup, inert CTAs.
- `apps/web/app/(editor)/Provider.tsx:15` and `editor/[workflowId]/page.tsx:10` — duplicate ReactFlowProvider.
- `apps/web/components/workflow/editor/Editor.tsx:79-102,209-222` — double selection write, local duplicate graph state, empty DnD handler.
- `apps/web/stores/workflow/bootstrap/WorkflowSessionBootstrap.tsx:80-102` — undebounced Dexie write, autosave skipped for unsynced draft.
- Inline context values: `AuthProvider.tsx:83-92`, `NodeOutputContext.tsx:28`, `VaultProvider.tsx:83`; `hooks/workflow/config/useNodeConfigState.ts:42-63` — state updater side effects.
- `WorkflowProvider.tsx:74-142`, `DashboardContext.tsx:39-164`, `WorkspaceProvider.tsx:50-212` — reducer in component, dropped refresh, global mutable id, shallow rollback, missing catches.
- Dashboard mock data: `Dashboard.tsx:42-51,75-77,93`, `MetricGrid.tsx:17-19`, `ExecutionChart.tsx:12-15`.
- Design tokens: `globals.css:158-168,228,231-253,268-278,297-403`; 30 files with raw hex; `lib/utils.ts:16` imports Node `crypto` into client utils.
- Realtime: `stores/workflow/adapters/workflowRealtime.ts:13-16,50-67` — arbitrary string actions unvalidated.

## Commands and exact outcomes
- `pnpm exec tsc --noEmit --incremental false -p apps/web/tsconfig.json` → `TSC_EXIT=0`.
- `pnpm --filter frontend exec eslint .` → `217 problems (0 errors, 217 warnings)`, exit 0.
- `find apps/web/app ...` → only `auth/callback/route.ts`; no `/sign-in` or `/auth/auth-code-error` routes.
- `rg` unavailable; used `grep`.
- Working tree showed three coordinator-owned `.agents/*` modifications; no source changes by agent.

## Acceptance
All 16 defects have severity, reproduction path, observed/expected behavior, and evidence. Browser runtime impact marked inferred where not verified.

## Findings, risks, open questions
No browser verification; missing API auth routes may exist as external service; some placeholders may be intentional; no task metadata confirmed no-op controls intentional.

## Pre-existing errors
217 lint warnings; broken route targets; no-op handlers; design-token violations; Node crypto in shared client utils.

## Changes / commit
No changes made; nothing to commit.

## Next safe action
Sequence fixes: auth/routes → integrations/vault → landing/editor ownership → persistence/state races → navigation/dashboard/tokens/bundle hygiene.
