# T-205 — Security audit

- Agent role: `security`
- Status: done; sign-off **BLOCKED-WITH-REASONS**
- Scope: API auth/authz, public deployment execution, vault secrets, execution/log mutation, CORS, sandboxing, egress, secrets/logging, process handlers, supply chain signals
- Mode: READ-ONLY, no lease, no edits; no secret values echoed

## Summary
Meaningful controls exist: Supabase bearer auth on core routes, webhook credential stripping, public-execution rate limit, HTTP-node SSRF/egress checks with pinned dispatcher, isolated-vm transform sandbox with bounds, and redacting logger with tests. Authorization and exposure gaps block sign-off pending remediation/verification.

## Evidence (file:line)
- Controls: `apps/api/src/middleware/supabaseAuth.ts:3-17`; route mounts `workflow.routes.ts:28`, `execution.route.ts:24-44`, `executions.logs.route.ts:14`, `vault.route.ts:8-13`, `workspace.route.ts:13`; `apps/api/src/schemas/webhook-data.ts:12-67` applied at `execute-workflow.use-case.ts:52`; `apps/api/src/index.ts:34-43`; `packages/sdk/node-http-request/src/egress.ts:36-162`, `pinned-dispatcher.ts:8-38`; `packages/sdk/node-transform/src/execution/execution.ts:5-120`; `packages/shared/src/utils/logger.ts:8-190`.
- HIGH: `apps/api/src/controllers/execution.logs.controller.ts:53-75` + `packages/db/src/repository/execution.logs.repository.ts:13-24` — user ID extracted but not used in update; IDOR on log PATCH.
- HIGH: `apps/api/src/routes/deployment.route.ts:6` + `apps/api/src/application/deployed-execution.service.ts:36-73` — unauthenticated public execution; private path uses timing-safe key compare but no per-deployment lockout/throttle. User has approved keeping public execution with compensating controls (D-11).
- MEDIUM: `apps/api/src/controllers/vault.controllers.ts:68-83` returns decrypted secret over API.
- MEDIUM: `apps/api/src/controllers/execution.controller.ts:105-133`, `execution.logs.controller.ts:11-48` allow client-provided telemetry mutations.
- MEDIUM: `apps/api/src/index.ts:22-24` wildcard CORS.
- MEDIUM/latent: `apps/api/src/middleware/auth.ts:5-27` unused/broken Express header access; prefix constant collision at `packages/shared/src/constants/index.ts:56`.
- LOW: raw console logging in `deploy.workflow.controller.ts:18,75,86,97,109,128,138,150,156,186,210`, `execution.controller.ts:67,77`, `vault.controllers.ts:15,32,56,80`; `apps/api/src/index.ts:68-76` continues after `uncaughtException`.

## Commands and exact outcomes
- `git status --short`, `git log --oneline -5`, `git ls-files`, `find`, `git grep`, targeted reads → findings above.
- Not run: `pnpm audit`, tests, build, exploit/PoC, any mutating command.

## Acceptance
Findings with file:line: met. Severity/impact: met. Explicit sign-off status: BLOCKED-WITH-REASONS. No secrets echoed: met. No edits: met.

## Findings/recommendations
1. Add ownership scoping to execution-log update/delete paths with negative tests (blocks acceptance).
2. Confirm public-execution threat model; implement D-11 controls (per-deployment/IP quota, audit log, payload limits, visibility rules) before sign-off.
3. Minimize plaintext secret reveal; add re-auth/audit/no-cache if UI requires it.
4. Restrict telemetry mutation endpoints to internal runtime role; validate strictly.
5. Env-driven CORS allowlist; remove/fix dead `requireKey`; unify secret prefix constants; route logs through redactor; fail fast on uncaught exception.

## Unverified / residual risk
Supabase RLS/policies, DB migrations, IAM/secrets storage, full dependency vulnerabilities, all node executors, frontend token/XSS/CSRF posture, observable retention. Runtime configuration can reintroduce exposure regardless of code fixes.

## Pre-existing errors
Dead incompatible auth middleware, unused `VAULT_SECRET` assertion at `vault.controllers.ts:11`, coordinator-owned `.agents/*` modifications observed during audit.

## Changes / commit
No changes made; nothing to commit.

## Next safe action
Remediate high findings first; re-run security review with D-11 controls; then grant security sign-off for affected paths.
