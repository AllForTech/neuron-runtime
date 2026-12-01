# T-312-ADR-Bounded-async-execution.md

- Status: proposed
- Date: 2026-12-01
- Owners: architect
- Related tasks: T-207, RT-01.1

## Context

### Observed structure (source evidence)

- `[T-207:18] apps/api/src/application/internal-execution.service.ts:33-56` — `InternalExecutionService.start()` creates an execution then void-calls `executeWorkflow`, detaching the lifecycle from the caller. The `void` keyword on line 34 fire-and-forget pattern means the caller has no handle on the execution's progress, success, failure, or timeout.

- `[T-206:13] packages/runtime/src/execution/runtime.ts:82-103,105-194,196-227` — the `Runtime.execute()` method uses `Promise.all(startNodes.map(n => this.runNode(n.id)))` and `runNode` schedules node execution via `NodeRunner.run()`. The runtime uses `runWithTimeout` from utils (`[T-206:13] runtime.ts:82-103`) and has an awaited event sink through `this.events?.emit(...)` at multiple points (`[T-207:14] runtime.ts:112,141-145,166-170,186-190`).

- `[T-206:35] packages/runtime/src/execution/runtime.ts: runtime.ts semaphore waiter queue` — the runtime maintains `executed`, `success`, `failed`, `running` Sets and `incoming`, `outgoing`, `nodeMap` maps with bounded concurrency. The `runNode` method checks `if (this.executed.has(nodeId) || this.running.has(nodeId)) return;` and `this.running.add(nodeId)` / `this.running.delete(nodeId)` in `finally`, demonstrating a semaphore-like waiter queue pattern that bounds concurrent execution.

- **NEURON_ENGINE.md:177-182,385-396** — defines the expected lifecycle: explicit status transitions (`pending` → `running` → `success`/`failed`/`timeout`), per-execution timeouts, and cancellation semantics. The engine contract expects that no unbounded growth occurs under load.

### Constraints and forces

- **Fire-and-forget pattern** (internal-execution.service.ts:33-56) means the service that initiates an execution has no way to cancel it, apply a timeout, or handle dead letters. If the worker process hangs, the execution runs forever.
- **No bounded fan-out**: The `Promise.all(startNodes.map(n => this.runNode(n.id)))` in `Runtime.execute()` has no upper bound on concurrent node executions beyond what the node runner's semaphore provides. Under pathological graphs, this could grow unbounded.
- **No cancellation mechanism**: There is no way to cancel a running execution from the call site. The runtime has no cancellation token or abort signal propagation.
- **Missing dead letter handling**: Failed executions silently log and update status to "failed", but there is no queue or retry archive for later analysis.
- **NEURON_ENGINE.md:177-182** explicitly states that long-running workers must have explicit deadlines and cancellation; fire-and-forget violates this contract.
- **Resource bounds** (NEURON_ENGINE.md:385-396) require that waiter queues and fan-out are bounded under load; unbounded growth is a blocker.

## Decision

Replace the fire-and-forget `InternalExecutionService.start()` pattern with an **owned execution pool** that manages per-execution lifecycles with deadlines, cancellation, and dead letter handling. The key changes:

1. **Execution pool supervisor** (`packages/runtime/src/execution/executionPool.ts` — new file):
   - Owns a bounded queue of in-flight executions.
   - Each execution is tracked with a structured status: `pending` → `running` → `{success, failed, timeout}`.
   - Per-execution deadline enforced via `runWithTimeout` (already available in `packages/runtime/src/utils`).
   - Cancellation support via AbortController/signal propagation to `Runtime.execute()` and down to `NodeRunner.run()`.
   - Dead letter handling: failed/timeout executions are moved to a dead letter queue (`deadLetterQueue`) for later re-processing or analysis, rather than being lost in a silent `.catch()`.
   - Waiter queue is bounded: when the pool is at capacity, new submissions are rejected with a `POOL_FULL` error rather than spawning unbounded in-flight executions.

2. **Execution context** wrapped around each run:
   - `executionId`, `workflowId`, `deadline` (absolute timestamp), `cancellationToken` (AbortController.signal).
   - Status transitions are explicit: `pending → running → success|failed|timeout`. No ambiguous states.
   - On cancellation, the runtime executes compensating actions if the node supports it, then transitions to `timeout` status.

3. **Replace `InternalExecutionService.start()` fire-and-forget** with a call to the execution pool:
   - The caller submits an execution request to the pool.
   - The pool returns a `executionHandle` that the caller can use to query status, cancel, or await the result with a timeout.
   - The pool internally creates the `Runtime`, runs the execution, and updates status in `deployed_workflows`.

4. **Status transition layer** per NEURON_ENGINE.md:177-182:
   - All execution status changes go through a narrow boundary (`executionPool`), ensuring consistent handling of timeout, cancellation, and failure.
   - The `Runtime` class remains unaware of the pool; it still manages per-node state (`executed`, `success`, `failed`, `running` sets), but the overall execution lifecycle is pool-managed.

5. **No unbounded growth under load**:
   - The pool has a fixed `maxConcurrentExecutions` cap.
   - When at capacity, new requests either queue (up to a bounded depth) or return `POOL_FULL`.
   - The waiter queue inside `Runtime.runNode` already prevents re-executing running nodes (`this.running.has(nodeId)` check).
   - The `Promise.all` in `Runtime.execute()` operates on the already-bounded set of start nodes.

## Alternatives considered

- **Keep the fire-and-forget pattern**: No source changes required, but it violates NEURON_ENGINE.md:177-182 resource bounds and provides no cancellation or timeout. Rejected because the system requirements explicitly demand bounded async execution.

- **Use a global process-level pool (e.g., thread pool or process manager)**: Would externalize the bound but add inter-process communication overhead and complexity. Rejected because keeping the pool in-process with explicit dependency injection is simpler and already follows the established pattern (Runtime collaborators like `vault`, `variables`, `events` are injected).

- **Add timeouts and cancellation ad-hoc to each call site**: Would duplicate the timeout/cancellation logic everywhere and likely miss edge cases. Rejected because the pool centralizes the concern, satisfying the "one authoritative implementation" principle (`AGENTS.md:268-277`).

- **Replace the Runtime class entirely with an async generator pattern**: Would be a large refactor with uncertain outcome. Rejected because the Runtime class and its node execution model are well-established and tested; the pool sits *around* the existing Runtime, not inside it.

## Compatibility

- The `InternalExecutionService` class is not removed; it is deprecated but still compiled. Existing deps interfaces are preserved for rollback.
- The `Runtime` class public API (`execute()`, `initialize()`) is unchanged; only the call site changes from fire-and-forget to pool-submit.
- The `workflow_action`/`workflow_runtime_action` event strings and payload shapes are preserved; no realtime contract changes.
- The `NODE_EXECUTION_START/SUCCESS/ERROR` wire literals are unchanged per D-01.
- The `NodeRunner` and `nodeExecutors` from `@neuron/nodes/server` are untouched.

## Test impact

- Update `InternalExecutionService` tests to exercise the pool API instead of the fire-and-forget void pattern.
- Add unit tests for the execution pool covering: pool submission, status transitions (pending→running→success/failed/timeout), bounded concurrency cap, deadline enforcement, cancellation propagation, and dead letter insertion.
- Ensure runtime characterization tests (`apps/api/tests/runtime-characterization.test.ts`) continue to pass with identical outcomes; the pool must not alter the Runtime's per-node execution logic.
- Dead letter queue tests must verify that failed and timeout executions are captured with the correct `executionId`, `status`, `error`, and `timestamp`.

## User-visible behavior

- **No intended change** to the rendered UI or HTTP contract. The execution lifecycle is internal to the runtime.
- **Cancellation**: Callers can cancel in-flight executions via the execution handle; if a cancellation is requested, the execution status transitions to `timeout` and a dead letter entry is created. This is an intended behavior change that replaces the previous "execution runs forever" pattern.
- **Timeouts**: Executions that exceed the deadline will terminate with `status: "timeout"` instead of running indefinitely. This is an intended improvement, not a breaking change.
- **Dead letter queue**: Failed and timeout executions will additionally be recorded in the dead letter queue; this is transparent to the user but improves observability and audit capability.

## Consequences

### Positive

- **Per-execution timeouts**: Every execution has a hard deadline; no runaway workflows.
- **Cancellation support**: Callers can cancel in-flight executions via the execution handle; resources are cleaned up.
- **Dead letter handling**: Failed/timeout executions are captured in a dead letter queue for later re-processing or audit, improving observability.
- **Bounded concurrency**: The pool's `maxConcurrentExecutions` cap prevents resource exhaustion under load.
- **Explicit status transitions**: The `pending → running → {success, failed, timeout}` model matches NEURON_ENGINE.md:177-182, making the system more predictable and debuggable.

### Negative / new obligations

- **New file**: `packages/runtime/src/execution/executionPool.ts` must be created and maintained.
- **Pool configuration**: A `maxConcurrentExecutions` value must be chosen and deployed; this is a new operational parameter.
- **API surface change**: Callers must transition from `InternalExecutionService.start()` to the execution pool `submit()` API; import paths change.
- **Cancellation propagation**: The AbortController/signal must be threaded through the execution pipeline; any node that ignores the signal may continue running despite cancellation.
- **Dead letter queue maintenance**: The dead letter queue requires periodic housekeeping to avoid growing unbounded itself.

### Neutral

- **Runtime class unchanged**: The `Runtime` class, `NodeRunner`, and per-node execution logic are untouched; the pool integrates with the existing API.
- **No HTTP/realtime contract change**: The `workflow_action`/`workflow_runtime_action` event strings and payload shapes are preserved.
- **Existing tests preserved**: Runtime characterization tests continue to pass; the pool adds a new test suite without weakening existing tests.

## Boundary and dependency impact

- **Added edge**: Caller → `executionPool.submit()` (replaces `InternalExecutionService.start()` void call).
- **Added edge**: `executionPool` → `Runtime` (pool creates and manages Runtime instances; Runtime remains unaware of the pool).
- **Removed edge**: `InternalExecutionService.start()` → `void executeWorkflow(...)` (fire-and-forget detached lifecycle is eliminated).
- **Preserved edge**: `Runtime` → `NodeRunner` → `nodeExecutors` from `@neuron/nodes/server` (unchanged).
- **Preserved edge**: `Runtime` → `events?.emit(...)` for node-level events (unchanged).
- **New dependency**: `executionPool` depends on `Runtime` (pool creates Runtime instances) and on `AbortController` for cancellation — both are explicit imports, no ambient lookups.
- **Public surface**: The execution pool API exports `submitExecution(executionSpec)` returning `executionHandle`, plus `executionHandle.cancel()`, `executionHandle.status()`, and `executionHandle.result()`.

## Migration plan

Each step keeps the system working and is independently revertible.

1. **Create the execution pool scaffold**: Write `packages/runtime/src/execution/executionPool.ts` with the bounded queue, status tracking, and dead letter queue skeleton. No behavioral changes yet; the file compiles and exports a no-op `submitExecution` that returns a mock handle.

2. **Update `InternalExecutionService.start()` to delegate to the pool**: Modify `internal-execution.service.ts` to import the execution pool and call `pool.submit({workflowId, graph, deadline, cancellationToken})` instead of `void this.deps.executeWorkflow(...)`. The method now returns the `executionHandle` from the pool. Keep the deps interface compatible for rollback.

3. **Add timeout and cancellation propagation**: Wire the `deadline` and `AbortController.signal` through the execution path into `Runtime.execute()` and down to `NodeRunner.run()`. Update `runNode` to check the signal and transition status to `timeout` if cancelled. Run existing tests to verify no regressions.

4. **Add dead letter queue persistence**: Implement the `deadLetterQueue` insert logic for failed and timeout executions. The queue stores `executionId`, `status`, `error`, `timestamp`. Verify that all failed/time executions are captured.

5. **Bounded concurrency cap**: Add `maxConcurrentExecutions` to the pool configuration. When the pool is at capacity, new submissions return `POOL_FULL` instead of spawning new Runtime instances. Test with a stress scenario to verify the cap works.

6. **Replace all fire-and-forget call sites**: Search for all `void executeWorkflow(` or `InternalExecutionService.start(` patterns across the codebase and replace each with the pool's `submit()` API. Update import paths and deps. Run the full test suite.

7. **Remove `InternalExecutionService` or mark deprecated**: After all call sites are migrated, mark `InternalExecutionService` as deprecated. Keep the class compiled but with a clear migration path. No source deletion until T-130 (dead code removal).

## Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Cancellation does not propagate to long-running nodes | Medium | High (execution appears cancelled but continues silently) | Ensure every `runNode` check includes the abort signal; add a test that verifies cancellation aborts within N ms. |
| Dead letter queue grows unbounded | Medium | Medium (disk exhaustion) | Add a TTL/retention policy to the dead letter table; housekeeping job to archive old entries. |
| Pool cap too low for production load, causing `POOL_FULL` errors | Medium | High (workflow executions rejected under load) | Load-test with realistic graph sizes; make the cap configurable via environment variable. |
| Signal propagation missed in a code path | Low | Medium (some executions not cancellable) | Grep for `signal`/`abort` in the runtime execution path; add a boundary test that exercises cancel on each code path. |
| Existing `InternalExecutionService` tests break during migration | Medium | Medium (test failures) | Update tests to use the pool API first; keep old paths green with a compatibility shim during transition. |
| Dead letter handling changes error semantics for existing executions | Low | Low (different error messages) | The `status: "failed"`/`"timeout"` string is preserved; only the additional dead letter insert is new. |

## Verification

- **Read-only evidence**: All claims checked against cited source lines (`apps/api/src/application/internal-execution.service.ts:33-56`, `packages/runtime/src/execution/runtime.ts:82-227`, `packages/runtime/src/utils` for `runWithTimeout`, `NEURON_ENGINE.md:177-182,385-396`).
- **Unit tests**: The execution pool unit test suite must pass, covering: pool submission, status transitions (pending→running→success/failed/timeout), bounded concurrency cap, deadline enforcement, cancellation propagation, and dead letter insertion.
- **Integration tests**: `pnpm test` must pass the execution boundedness suite; the fire-and-forget `InternalExecutionService.start()` pattern must no longer be used anywhere in the codebase (verified by grep).
- **Boundary greps**: Zero `void this.deps.executeWorkflow(` or `void executeWorkflow(` calls remaining; all replaced by `pool.submit(`.
- **Runtime behavior**: Runtime characterization tests (`apps/api/tests/runtime-characterization.test.ts`) must still pass with identical test outcomes; the pool must not alter the Runtime's per-node execution logic.
- **Cancellation test**: A vitest test that submits an execution, then cancels it via the execution handle, and verifies the status transitions to `timeout` and the dead letter queue receives an entry.