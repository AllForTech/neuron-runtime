# Architecture review — T-312

status: approved
scope: .agents/decisions/T-312-ADR-*.md, .agents/ledger.yaml
verdict: Two ADRs created for RT-01.1 batch: versioned deployment persistence and bounded async execution; both follow the established ADR format with all required sections.

## Observed structure
- `[T-207:15] packages/runtime/src/types/index.ts:7-21`, `apps/api/src/application/execute-workflow.use-case.ts:17-26`, `apps/api/src/schemas/deployment.ts:6-16`, `packages/shared/src/utils/execution.ts:15-23` — graph types, execute command, deployment schema, execution utilities
- `[T-207:20] apps/web/types/index.ts:5-8,74-85, constants/index.ts:141-164` — wire contracts, enums, runtime state
- `[T-200:17] packages/db/src/realtime/workflowBroadcast.ts:3-24` — realtime broadcast contracts
- `[T-207:18] apps/api/src/application/internal-execution.service.ts:33-56` — fire-and-forget void pattern
- `[T-206:13] packages/runtime/src/execution/runtime.ts:82-103,105-194,196-227` — timeout and semaphore waiter queue
- `[T-206:35] packages/runtime/src/execution/runtime.ts` — resource bounds, semaphore waiter queue

## Findings
- [major] `deployed_workflows` table has `nodes`/`edges` jsonb but no version field; version tracking needed for D-09 and RT-03.3 — resolved by linking to existing `workflow_versions` table
- [major] `InternalExecutionService.start()` fire-and-forget void at `:33-56` has no cancellation, timeout, or dead letter handling — resolved by owned execution pool with bounded concurrency
- [minor] `workflow_versions` table already exists in schema but not wired into deployment flow — resolved by migration plan
- [minor] no single authoritative owner for executor registry was documented — already addressed by prior T-312 ADR runtime-kernel-ownership

## Boundary and dependency impact
- ADR 3: Added edge `deployed_workflows` → `workflow_versions` via `currentVersionId` FK; `deployed_workflows` retains nodes/edges jsonb but now references version; execution/broadcast read path joins through version
- ADR 4: Replaced `InternalExecutionService.start()` → `void executeWorkflow()` edge with `caller → executionPool.submit()` edge; `executionPool` → `Runtime` added; fire-and-forget edge removed; `Runtime` → `NodeRunner` preserved

## Recommended design
- ADR 3: Use `workflow_versions` table as authoritative source for deployment graph versions; add `currentVersionId` foreign key from `deployed_workflows`; migration retroactively populates versions from existing data
- ADR 4: Create `executionPool` supervisor with bounded queue, per-execution deadlines via `runWithTimeout`, AbortController/signal cancellation, dead letter queue; replace fire-and-forget with pool-submit API; pool caps prevent unbounded growth

## Migration sequence
1. **ADR 3, step 1**: Write migration script that iterates `deployed_workflows`, inserts `workflow_versions` records with `versionNumber=1`, sets `currentVersionId` — run against staging
2. **ADR 3, step 2**: Add nullable `currentVersionId` column to `deployed_workflows` with FK to `workflow_versions.id` — deploy schema change
3. **ADR 3, step 3**: Update deployment save flow to insert `workflow_versions` and set `currentVersionId` — deploy with feature flag
4. **ADR 3, step 4**: Update execution read path and realtime broadcast to read graph from `workflow_versions` joined via `currentVersionId` — verify graph content identical
5. **ADR 3, step 5**: Make `currentVersionId` non-nullable after all records migrated — full version adoption
6. **ADR 3, step 6**: Add rollback API endpoint that updates `currentVersionId` to point at prior version — no further schema changes
7. **ADR 4, step 1**: Create `executionPool.ts` scaffold with bounded queue, status tracking, dead letter queue skeleton; compile and export no-op `submitExecution`
8. **ADR 4, step 2**: Update `InternalExecutionService.start()` to delegate to pool via `pool.submit({workflowId, graph, deadline, cancellationToken})` — return `executionHandle`
9. **ADR 4, step 3**: Wire `deadline` and `AbortController.signal` through execution path into `Runtime.execute()` and `NodeRunner.run()` — check signal in `runNode`, transition to `timeout` if cancelled
10. **ADR 4, step 4**: Add dead letter queue persistence for failed/timeout executions — store `executionId`, `status`, `error`, `timestamp`
11. **ADR 4, step 5**: Add `maxConcurrentExecutions` cap to pool config — at capacity, return `POOL_FULL` instead of spawning new Runtime instances
12. **ADR 4, step 6**: Replace all fire-and-forget call sites with pool `submit()` API — grep and update all `void executeWorkflow(` and `InternalExecutionService.start(` patterns
13. **ADR 4, step 7**: Mark `InternalExecutionService` deprecated after full migration — keep compiled but no new call sites

## ADRs
- `.agents/decisions/T-312-ADR-versioned-deployment-persistence.md` — versioned deployment persistence strategy
- `.agents/decisions/T-312-ADR-bounded-async-execution.md` — bounded async execution strategy

## Risks
- Migration script misses records or creates inconsistent state (mitigation: transactional migration, verify count match, keep reversion script) — ADR 3
- Cancellation does not propagate to long-running nodes (mitigation: ensure every `runNode` check includes abort signal; test cancellation within N ms) — ADR 4
- Dead letter queue grows unbounded (mitigation: TTL/retention policy, housekeeping job) — ADR 4
- Pool cap too low for production load, causing `POOL_FULL` errors (mitigation: load-test with realistic graphs, make cap configurable) — ADR 4

## Open questions
- Should the `workflow_versions` table `versionNumber` start at 0 or 1? (Default: 1, matching the migration pattern of assigning version 1 to existing records)
- What is the appropriate `maxConcurrentExecutions` cap value for production? (Configurable via environment variable; default to be determined by load testing)
- Should the dead letter queue be in the same database or a separate persistence layer? (Same database, table `execution_dead_letters`, per the migration plan in ADR 4)
- Are there out-of-repo consumers of the fire-and-forget `InternalExecutionService` pattern that need advance notification? (Grepped in-repo only; out-of-repo consumers unverified — treat as open question for T-124 gate)