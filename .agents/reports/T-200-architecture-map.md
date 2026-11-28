# T-200 — Architecture, boundary, data-flow, contract, and ownership map

- Agent role: `explore`
- Status: done (read-only research)
- Scope: entire repository; HEAD `a4e747035b04805e02c7edd0b7db06383ce80617`
- Mode: READ-ONLY, no lease, no edits

## Summary
pnpm/Turbo monorepo with `apps/api`, `apps/web`, and domain packages. Intended flow is UI → client → API application use case → `@neuron/runtime` with injected ports/adapters → DB/realtime. Runtime is already decoupled from `@neuron/db` and editor enums; API execution orchestration is consolidated in application services. Boundary leakage remains: controllers and web still import `@neuron/db`, the legacy editor context shim is live, and duplicate `ReactFlowProvider`s exist.

## Evidence (file:line)
- Workspace: `pnpm-workspace.yaml:1-5`, `turbo.json:1-35`, `package.json:1-27`, `vitest.config.mts:11-47`, `.github/workflows/ci.yml:19-44`.
- Runtime ports: `packages/runtime/src/types/index.ts:1-42`, `packages/runtime/src/execution/runtime.ts:1-12`, `apps/api/src/adapters/defaultRuntimeCollaborators.ts:10-18`.
- Application: `apps/api/src/application/execute-workflow.use-case.ts:38-72`, `internal-execution.service.ts:20-63`, `deployed-execution.service.ts:33-113`.
- Leakage: `apps/api/src/controllers/workflow.controllers.ts:2-13`, `deploy.workflow.controller.ts:1-13`; 25 `@neuron/db` matches in `apps/web` (e.g. `apps/web/lib/utils.ts:18`, `providers/WorkflowProvider.tsx:12`).
- Shim/provider: `apps/web/providers/WorkflowEditorProvider.tsx:3-10,130-182,389-394`; `apps/web/app/(editor)/Provider.tsx:15`; `apps/web/app/(editor)/editor/[workflowId]/page.tsx:10`.
- Realtime wire: `packages/db/src/realtime/workflowBroadcast.ts:3-24`, `apps/web/stores/workflow/adapters/workflowRealtime.ts:42-68`.
- Node registries: `packages/nodes/src/server/index.ts:15-30`, `packages/nodes/src/client/index.ts:15-39`.

## Commands and exact outcomes
- `git status --porcelain=v1 --branch`, `git rev-parse HEAD`, `git branch --show-current` → branch `refactor/module-boundaries-cleanup`, HEAD `a4e7470`.
- `git ls-files | wc -l` → 684 tracked files; top-level dirs `.agents`, `apps`, `context`, `.github`, `packages`, `tests`.
- Grep forbidden runtime imports and cross-package relative imports → no matches.
- Grep `@neuron/db` in `apps/web` → 25 matches (23 imports).
- Grep `@xyflow/react` → no source matches despite manifest declaration; `motion` zero imports, `framer-motion` 19.

## Acceptance
- file:line evidence: met.
- Ownership map proposal: delivered in chat; coordinator to apply. Proposed boundaries: coordinator (`.agents/**`), documenter (`AGENTS.md`, `context/**`, docs), foundation (manifests, CI, tooling), bugfixer (API transport, DB/auth adapters), coder (application/runtime/shared/web state), ui-ux-designer (design tokens and product UI), with signoff overlays for security/architect/UI.
- Observed vs inference separated: met.
- No edits: met.

## Findings, risks, open questions
- Runtime domain is not fully pure (`Date.now()` at `runtime.ts:151`, raw console at `:213-215`).
- `Logic.Delay` maps to `conditionNodeExecutor` (`packages/nodes/src/server/index.ts:29`).
- `packages/client/src/base.ts`, `deployments.ts`, `packages/nodes/src/types/node.contract.ts` are empty.
- `tooling/*` declared but empty; `packages/eslint-config` exports missing `base.js`/`next.js`.
- Out-of-repo consumers of the legacy editor context remain unverified.
- Realtime payloads forwarded as arbitrary strings with no schema validation.

## Pre-existing errors
Root `start:api` path mismatch, malformed `start` script, `ignoreBuildErrors: true`, `strict: false` in web, `@ts-ignore` in workflow controller, wildcard CORS, raw hex design violations, unreachable 404 branch, stale ADR details.

## Changes / commit
No changes made; nothing to commit.

## Next safe action
Apply the proposed ownership map with non-colliding task IDs, then grant disjoint implementation leases only after user decisions and specialist sign-offs.
