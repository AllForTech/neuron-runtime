# T-312-ADR-Runtime-kernel-ownership.md

- Status: accepted
- Date: 2026-12-01
- Owners: architect
- Related tasks: T-207, RT-01.1

## Context

### Observed structure (source evidence)

- `[T-207:14] runtime.ts:21-34,90-91,140-145,166-170,218-226` mutable state — the `Runtime` class in `packages/runtime/src/execution/runtime.ts` owns per-execution mutable state: `executed`, `success`, `failed`, `running` Sets; `incoming`, `outgoing`, `nodeMap` maps; `globalVariables`, `contextNode`, `nodesContext`; `finalResponse`.

- `[T-207:16] node.registry.ts:12-49, branching.ts:8, commented node.runtime.ts:1-65, resolveTemplate.ts:1-98` duplicates — there are competing node registries: `apps/api/src/engine/node.registry.ts` defines its own executors (trigger, httpNode, condition, llmNode, decisionNode, integrationNode, outputNode, contextNode, respondNode); `packages/runtime/src/execution/nodeRunner.ts:1` imports `nodeExecutors` from `@neuron/nodes/server`; `apps/web/registry/nodeRegistry.ts:42` is a presentation-level registry with icons/validation (different responsibility).

- `[T-207:18] internal-execution.service.ts:33-56` fire-and-forget — `InternalExecutionService.start()` creates a execution then void-calls `executeWorkflow`, detaching the lifecycle from the caller.

- `[T-206:13] runtime.ts:82-103,105-194,196-227` timeout/clock issues — the runtime uses `runWithTimeout` from utils; `NodeRunner.run` uses `policy.timeoutMs` with `runWithTimeout`.

- `[T-207:20] apps/web/types/index.ts:5-8,74-85, constants/index.ts:141-164` wire contracts — the web-local `WorkflowEditorActionType` enum duplicates the shared enum in `packages/shared/src/constants/index.ts:1-24`.

- `[T-200:17] packages/db/src/realtime/workflowBroadcast.ts:3-24` realtime contracts — action events dispatch on channel `workflow_${runId}` with event `workflow_action` and payload `{ type, ...payload }`.

### Ownership question

Who owns the runtime kernel and the executor registry? The observed evidence points to three candidates:

1. **API layer** (`apps/api/src/engine/node.registry.ts`): Owns a duplicate node registry with its own executor definitions. This registry has no live importers beyond self-references and is effectively dead code except for the commented-out `node.runtime.ts`.

2. **Packages/runtime layer** (`packages/runtime/src/execution/nodeRunner.ts`): The `NodeRunner` consumes `nodeExecutors` from `@neuron/nodes/server` at construction time (`import { nodeExecutors } from "@neuron/nodes/server"`). The `Runtime` class does not own or manage executors; it receives them indirectly through the execution flow.

3. **Composition root** (implied by `ExecuteWorkflowType` and `NodeRunner` wiring): The `ExecuteWorkflowType` in `packages/runtime/src/types/index.ts:33-42` accepts collaborators `vault`, `variables`, `events` but does not include an executor registry. The `NodeRunner` is constructed without parameters and reads from the package-level `nodeExecutors` import.

The boundary is unclear because the executor registry is split across the API layer (duplicate, dead) and the runtime package (consumed via `@neuron/nodes/server`), with no single authoritative owner documented.

## Decision

The executor registry is **owned by the `packages/nodes` package** (exported via `@neuron/nodes/server`), and the runtime's `NodeRunner` consumes it as a read-only dependency. The `Runtime` class kernel owns per-execution mutable state (executed/failed/succeeded sets, nodeMap, globalVariables, contextNode, nodesContext, finalResponse) but does not own or manage the executor registry itself. The API layer's `node.registry.ts` is a duplicate with no live consumers and should be reconciled to the single source at `@neuron/nodes/server`.

The composition root (`apps/api/src/index.ts` or the deployment entry point) is responsible for wiring `nodeExecutors` into `NodeRunner` at startup, not for owning the registry definition. The `Runtime` class remains unaware of executor registration; it only uses executors through the `NodeRunner` bridge.

## Rationale

- **Single authoritative source**: The `@neuron/nodes/server` package is the one actually wired into execution via `packages/nodes/src/server/index.ts:1-16` and `NodeRunner` (`packages/runtime/src/execution/nodeRunner.ts:2,11`). Having a duplicate registry in the API layer creates inconsistency and violates the single-responsibility principle.
- **Separation of kernel vs. registry**: The `Runtime` class kernel manages execution state flow (which nodes run, in what order, with what outcomes). The executor registry is a pluggable capability — a mapping from node type to implementation. These are separate concerns.
- **No hidden global**: The registry is consumed by `NodeRunner` at construction time, making the dependency explicit. The `Runtime` class never references the registry directly.
- **Consistent with existing pattern**: `IVaultResolver`, `WorkflowVariableSource`, and `WorkflowEventSink` were similarly extracted as ports in T-003 D3; the executor registry follows the same pattern.

## Rejected alternatives

- *Have the `Runtime` class own and manage the executor registry*: Would couple the execution kernel to node executor definitions, making the kernel responsible for discovering executors and violating the principle that the kernel orchestrates state, it does not define node implementations.
- *Keep the API layer's `node.registry.ts` as the source of truth*: The registry there has no live importers (only self-imports and commented-out code); keeping it as authority would perpetuate dead code and create a competing representation with the `@neuron/nodes/server` package.
- *Make the executor registry a global ambient lookup*: Would reintroduce hidden coupling and make the system harder to test and reason about; explicit dependency injection was validated by T-003 D3.

## Compatibility

- The literal strings for node execution events (`NODE_EXECUTION_START = "NODE_EXECUTION_START"`, `NODE_EXECUTION_SUCCESS = "NODE_EXECUTION_SUCCESS"`, `NODE_EXECUTION_ERROR = "NODE_EXECUTION_ERROR"`) remain unchanged — these are wire contracts preserved per D-01 and ledger T-111.
- The `nodeExecutors` export from `@neuron/nodes/server` is unchanged. The `NodeRunner` API (`run(node, resolvedConfig)`) is unchanged.
- The `Runtime` class public API (`initialize()`, `execute()`, the returned `{ nodesContext, globalVariables, response }`) is unchanged.
- The API layer's `node.registry.ts` is not deleted by this ADR; it is flagged for reconciliation in a follow-up task. No runtime behavior changes.

## Test impact

- Tests for `NodeRunner` must verify that executors are resolved from `@neuron/nodes/server`, not from a local duplicate registry. The test at `apps/api/tests/runtime-characterization.test.ts:4` (`executors: {} as Record<string, ...>`) should be updated to mock `@neuron/nodes/server` executors rather than inline registries.
- Tests for `Runtime` must verify that the executor resolution path goes through `NodeRunner` and that the `Runtime` class does not directly import or manage node executors.
- The API layer's `node.registry.ts` should be verified as having zero live importers before any deletion follow-up.

## User-visible behavior

**No intended change.** The same executors run the same nodes; only the ownership boundary is clarified. The `Runtime` class continues to execute workflows identically; the `NodeRunner` continues to resolve executors from `@neuron/nodes/server`. The only effect is that the provenance of the executor registry is now documented and single-sourced, eliminating the previous ambiguity between the API layer duplicate and the packages/runtime consumption.

## Boundary and dependency impact

- **Removed edge**: `apps/api/src/engine/node.registry.ts` → its own executor definitions (duplicate, no live importers).
- **Preserved edge**: `packages/runtime/src/execution/nodeRunner.ts` → `nodeExecutors` from `@neuron/nodes/server` (construction-time dependency, explicit import).
- **Added clarity**: `Runtime` class does not import or manage executor registry; `NodeRunner` is the sole consumer of `@neuron/nodes/server` executors.
- **Public surface**: `ExecuteWorkflowType` collaborators (`vault`, `variables`, `events`) unchanged; no new public surface added.

## Migration plan

This ADR is a documentation/boundary decision. No source changes are required by this ADR alone. The migration steps are:

1. **Verify**: Confirm that `apps/api/src/engine/node.registry.ts` has zero live importers (grep all `import { nodeRegistry }` and `nodeRegistry.*` across `apps/`, `packages/`).
2. **Document**: Record this ADR as the authoritative boundary; future reviewers should follow this decision when touching executor or registry code.
3. **Reconcile (future task)**: In a follow-up, either delete the duplicate `node.registry.ts` executors or replace their usage with delegations to `@neuron/nodes/server` executors, ensuring no runtime breakage.

## Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Duplicate registry persists undetected, causing future divergence | Medium | Medium (two authorities for executor definitions) | This ADR documents the boundary; grep verification in step 1 prevents drift |
| `Runtime` class indirectly affected by executor changes | Low | Low (Runtime does not reference registry; changes flow through NodeRunner) | NodeRunner is the single bridge; Runtime tests should not mock executors directly |
| `node.registry.ts` deletion breaks an unknown importer | Low | Medium (unexpected breakage) | Step 1 of migration plan explicitly greps for importers before any deletion |