# T-207 — Architecture review

- Agent role: `architect`
- Status: done; architecture sign-off **withheld** (`needs_review`)
- Scope: runtime orchestration, API boundaries, shared contracts, node registries, persistence/realtime, client/web boundaries, validation/build gates
- Mode: READ-ONLY, no lease, no edits, no ADRs written

## Summary
The intended ports/application architecture exists in part, but execution semantics, duplicated engine representations, `any`-typed graph contracts, unbounded async work, and incomplete API contracts prevent implementation sign-off. Direction: keep `api → runtime → shared ports`; inject executor registry; one versioned graph/wire schema family; remove legacy engine duplicates; bound async execution.

## Evidence (file:line)
- Contracts: `AGENTS.md:214-221,244-264,367-380,549-578,645-656,672-692`; `context/NEURON_ENGINE.md:30-34,70-74,143-183,217-231,256-309,385-396`.
- Application/runtime boundary: `apps/api/src/application/execute-workflow.use-case.ts:28-64`; `packages/runtime/src/types/index.ts:33-42`; `apps/api/src/engine/execution.ts:11-14`.
- Blockers: mutable runtime state `packages/runtime/src/execution/runtime.ts:21-34,90-91,218-226`; duplicate failure emits `:140-145,166-170`; awaited event sink `:112,141-145,166-170`; timing mix `Date.now()` at `:151` and `performance.now()` at `packages/shared/src/utils/telemetry.ts:19-20`.
- Type gaps: `packages/runtime/src/types/index.ts:7-21`, `execute-workflow.use-case.ts:17-26`, `apps/api/src/schemas/deployment.ts:6-16`, `packages/shared/src/utils/execution.ts:15-23`.
- Duplicates: `apps/api/src/engine/node.registry.ts:12-49`, `branching.ts:8`, commented `node.runtime.ts:1-65`, `resolveTemplate.ts:1-98` vs runtime implementations.
- Global registry: `nodeRunner.ts:1,11`, `packages/nodes/src/server/index.ts:15-29`, `client/index.ts:31-35`; `Logic.Delay` mis-mapped at server index `:29`.
- Async: `apps/api/src/application/internal-execution.service.ts:33-56` fire-and-forget `void`.
- API contracts: `apps/api/src/middleware/auth.ts:5-17`, `routes/auth.routes.ts:1-5`, `routes/deployment.route.ts:6`, `index.ts:37-44`.
- Web boundaries: `apps/web/types/index.ts:5-8,74-85`, `constants/index.ts:141-164`, `packages/client/src/workflows.ts:9`, `packages/db/src/client.ts:6-9`.
- Persistence: `vaultSecrets.ts:12-13`, `deployedWorkflows.ts:12-13`, `executionLogger.ts:5,25-26`, `vault.controllers.ts:34-42`.
- Policy gap: `packages/shared/src/types/nodes.ts:64-83`, `sdk/nodes-sdk/src/utils.ts:82-101` expose cache/rateLimit/concurrency/detach/logging not handled by `executionPolicy.ts:4-20`.
- Observability/errors: `runtime.ts:124-137,213-215`, `node-respond/execution.ts:14`, `utils/index.ts:93-103`, `apps/api/src/index.ts:48-57`, `workflow.controllers.ts:295-306`.

## Commands and exact outcomes
- `git status --porcelain=v1`, `git rev-parse HEAD`, `git ls-files`, manifest/config reads → succeeded.
- Two `rg` attempts → `rg: command not found`; used dedicated Grep tool.
- No build/test/lint/typecheck run (read-only); verification status not claimed.

## Acceptance
Audit delivered with file:line evidence. Sign-off on implementation sequencing withheld because boundaries are not single-owner, contracts duplicated/`any`, hidden mutable state, and execution unbounded.

## Recommendations / migration sequence
1. Characterize execution semantics with tests before changing behavior.
2. Fix contained defects: timeout default, duplicate failure events, context timing, misleading logs, `Logic.Delay`.
3. Define versioned graph/config/wire schemas in shared/client; validate at API boundary.
4. Inject executor registry via composition root; delete legacy engine after import scan.
5. Bound async execution with queue/pool, cancellation, deadlines, status transitions.
6. Migrate UI contracts from DB rows to shared/client DTOs; consolidate wire enums preserving strings.
7. Version deployment payloads; transactional execution order; safe vault schema migration.
8. Harden API contracts: working auth, non-GET execution, structured errors, gate/remove `/test`.
9. Restore validation gates with recorded checks.

ADRs required before implementation: runtime kernel/registry ownership, wire/action consolidation, versioned deployment persistence, bounded async execution.

## Open questions
Parallel vs sequential start nodes; whether cache/rateLimit/concurrency/detach/logging are planned or stale; durable queue vs in-process pool; GET side-effecting execution intent; `DATABASE_URL` import-time requirement; overlap disposition with security/infra findings.

## Pre-existing errors
Malformed/pointless start scripts, wildcard CORS, mounted `/test` mock route, empty auth router, commented Slack route, swallowed process events, broken `requireKey`, stale ledger baseline claim.

## Changes / commit
No changes made; nothing to commit.

## Next safe action
Do not begin structural implementation until coordinator records ADRs and user disposition for open questions; then lease characterization tests plus timeout/default-policy fix as the first bounded task.
