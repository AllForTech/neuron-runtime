# T-202 — Backend, database, deployment, build, and baseline audit

- Agent role: `explore`
- Status: done (read-only; safe baseline checks only)
- Scope: manifests, workspace wiring, API/runtime, DB schema/migrations, CI, documented commands, deployment artifacts
- Mode: READ-ONLY, no lease, no edits

## Summary
Declared safe checks are green: 31 test files / 165 tests passed; 24 TypeScript projects passed `tsc --noEmit`; declared lint exited 0 (web: 217 warnings). No declared baseline check failed. Deployment is unimplemented: no Dockerfile, Compose, deploy job, runtime export/packaging path, or README procedure. Database layer is functional but incomplete: forward-only migrations, a destructive constraint drop with no replacement, missing hot-path indexes, empty/unexported schema file, unreferenced migration runner.

## Evidence (file:line)
- Scripts/toolchain: `package.json:4-13,15-26`, `pnpm-workspace.yaml:1-5`, `turbo.json:5-35`, `vitest.config.mts:6-49`, `.github/workflows/ci.yml:3-44`.
- API/runtime: `apps/api/src/index.ts:17,21-23,26-44,48-78`; `apps/api/src/application/execute-workflow.use-case.ts:43-72`; `packages/runtime/src/execution/runtime.ts:82-227`; `nodeRunner.ts:34-92`.
- DB: `packages/db/package.json:13-19`, `drizzle.config.ts:5-14`, `migrate.ts:7-20`, `src/migrations/0000_silent_reavers.sql:1-146`, `0001_awesome_nuke.sql:1`, `meta/_journal.json:4-19`, `src/schemas/index.ts:5-15`, `workspaceSchema.ts:7`, `deployedWorkflows.ts:5-27`, `workflowSettingsSchema.ts:1` (empty), `repository/deployed.workflow.repository.ts:47-76`.
- Build config: `apps/web/next.config.ts:3-19`, `apps/web/package.json:5-12`, `apps/web/eslint.config.mjs:5-16`, `packages/ui/package.json:20-22`, `apps/api/tsup.config.ts:3-19`.
- Deployment absence: no Dockerfile/Compose/deploy job found; `packages/client/src/deployments.ts` empty and unexported; `packages/runtime/package.json:1-21` has no `bin`/`files`/CLI.
- Empty matched dirs: `packages/server`, `packages/types`, `packages/workflow`, `tooling/script`.

## Commands and exact outcomes
- `CI=true pnpm exec vitest run --no-cache --no-fsModuleCache --no-file-parallelism` → `Test Files 31 passed (31)`, `Tests 165 passed (165)`, `EXIT_CODE:0`, duration 102.43s.
- Per-project `tsc --noEmit --incremental false` for 24 projects → every `EXIT:0`.
- `eslint .` in `apps/web` → `217 problems (0 errors, 217 warnings)`, exit 0.
- `eslint . --max-warnings 0` (non-declared probe) → exit 1 with same 217 warnings.
- `eslint . --max-warnings 0` in `packages/ui` → exit 0 with React-version warning.
- Not run (mutating/out of scope): `pnpm install`, `pnpm build`, Turbo commands, `prettier --write`, dev/start scripts, DB generate/migrate/push, deploy.

## Acceptance
Declared commands with file:line evidence: met. Baseline results recorded verbatim: met. Deployment/DB completeness assessed: met. Pre-existing failures separated: met.

## Findings, risks, open questions
1. Root `start:api` points to `apps/api/dist/apps/api/src/index.js`; tsup emits `dist/index.js` (`package.json:11`, `apps/api/tsup.config.ts:4`).
2. `package.json:13` contains literal `node node`.
3. README has no install/env/validation/deploy commands; no `.env.example`.
4. CI uses `pnpm install` without `--frozen-lockfile`; no env/secrets; triggers only `main`.
5. `ignoreBuildErrors: true` weakens build gate.
6. No lint scripts for API/SDK/runtime/db; web lint tolerates warnings.
7. Stale `apps/api/package-lock.json` alongside canonical `pnpm-lock.yaml`.
8. Migration `0001` drops unique constraint without replacement; hot predicates lack composite indexes; `workspaces.user_id` lacks FK; Supabase `auth.users` assumed.
9. Portable deployment/export unimplemented relative to `context/NEURON_ENGINE.md:256-309`.
10. Runtime uses unbounded `Promise.all`, duplicate `node.failed` emits, raw console logs; compensating actions not implemented.
11. API double-loads dotenv, wildcard CORS, untyped global error handler, swallowed fatal events; module-level `executionOrderMap` leaks.

## Pre-existing errors
All findings above are pre-existing at HEAD; no declared safe check failed. Non-declared strict lint probe failed with 217 warnings.

## Changes / commit
No changes made; nothing to commit.

## Next safe action
Fix root start scripts, add `.env.example` and documented env/deploy procedure, enforce build types/CI gates, then add reviewed migration with indexes and a safe replacement for the dropped uniqueness.
