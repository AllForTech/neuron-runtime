# T-312-ADR-Wire-action-consolidation.md

- Status: accepted
- Date: 2026-12-01
- Owners: architect
- Related tasks: T-207, RT-01.1

## Context

### Observed structure (source evidence)

- `[T-207:20] apps/web/types/index.ts:5-8,74-85, constants/index.ts:141-164` wire contracts — the web-local `WorkflowEditorActionType` enum at `apps/web/constants/index.ts:141-173` is a duplicate/superset of the shared enum at `packages/shared/src/constants/index.ts:1-24`.

- The shared `WorkflowEditorActionType` enum (`packages/shared/src/constants/index.ts:1-24`) defines:
  - `NODE_EXECUTION_START = "NODE_EXECUTION_START"` (shared `:17-19` = web `:157-159`)
  - `NODE_EXECUTION_SUCCESS = "NODE_EXECUTION_SUCCESS"`
  - `NODE_EXECUTION_ERROR = "NODE_EXECUTION_ERROR"`

- The web-local `WorkflowEditorActionType` enum (`apps/web/constants/index.ts:141-173`) defines identical literal strings for the three execution types plus additional web-specific types (`UPDATE_GLOBAL_VARS`, `SET_DEPLOYMENT`, `UPDATE_DEPLOYMENT`, `SET_EXECUTIONS`, `UPDATE_EXECUTIONS`, `DELETE_EXECUTIONS`).

- `packages/db/src/realtime/workflowBroadcast.ts:3-24` dispatches on channel `workflow_${runId}` with event `workflow_action` and payload `{ type, ...payload }`. The `workflowRuntimeBroadcast` dispatches on the same channel with event `workflow_runtime_action` and the same payload shape.

- Wire strings are **frozen** per D-01 (compatibility policy): `NODE_EXECUTION_START`, `NODE_EXECUTION_SUCCESS`, `NODE_EXECUTION_ERROR`, `workflow_action`, `workflow_runtime_action` must not change.

- `[T-200:17] packages/db/src/realtime/workflowBroadcast.ts:3-24` realtime contracts — the broadcast adapter is the single source of truth for realtime action dispatch.

### Duplicate problem

Two competing `WorkflowEditorActionType` enums exist in different packages with overlapping but not identical definitions. The shared enum is the lower-level authority; the web-local enum duplicates the execution-type values and adds web-specific ones. This duplication creates risk of drift and makes the single source of action types ambiguous.

## Decision

Consolidate to a single source of `WorkflowEditorActionType` definitions. The authoritative source is `packages/shared/src/constants/index.ts` (the shared enum). The web-local `WorkflowEditorActionType` enum in `apps/web/constants/index.ts` is replaced to **re-export/alias the shared definitions**, removing the duplicate set of execution-type literals while preserving any web-specific types that do not overlap. All literal strings preserved in the shared enum remain unchanged:

- `NODE_EXECUTION_START = "NODE_EXECUTION_START"`
- `NODE_EXECUTION_SUCCESS = "NODE_EXECUTION_SUCCESS"`
- `NODE_EXECUTION_ERROR = "NODE_EXECUTION_ERROR"`

The `workflowBroadcast` adapter continues to use the same literal strings for `type` payload values. The `workflow_action` and `workflow_runtime_action` event channel names and event strings are unchanged.

Where the web-local enum had types not present in the shared enum (`UPDATE_GLOBAL_VARS`, `SET_DEPLOYMENT`, `UPDATE_DEPLOYMENT`, `SET_EXECUTIONS`, `UPDATE_EXECUTIONS`, `DELETE_EXECUTIONS`), these are reviewed case-by-case: if they are web-internal only, they remain in the web-local enum; if they map to shared concepts, they are added to the shared enum. For the initial consolidation, the overlapping execution-type values are unified under the shared enum, and the web-local enum is reduced to only web-private types.

## Rationale

- **Single authoritative source**: Having two enums with overlapping definitions is a competing representation, violating the "one authoritative implementation" principle (`AGENTS.md:268-277`). The shared enum at `packages/shared/src/constants/index.ts` is the established lower-level contract.
- **Preserve literal strings per D-01 and T-111**: All wire-visible strings (`NODE_EXECUTION_START`, `NODE_EXECUTION_SUCCESS`, `NODE_EXECUTION_ERROR`, `workflow_action`, `workflow_runtime_action`) are frozen and must not change. Consolidating under the shared enum preserves these invariants.
- **Minimize consumer impact**: The web-local enum values that are identical to the shared enum (`NODE_EXECUTION_START/SUCCESS/ERROR`) can be replaced by re-importing from shared or by alias. The web-specific types that have no shared counterpart remain in the web-local enum, so only the overlapping types change import source.
- **Reduce maintenance burden**: One enum to maintain instead of two that must be kept in sync manually.

## Rejected alternatives

- *Keep both enums with manual synchronization*: High risk of drift; no clear authority; past evidence shows the enums have drifted enough to already have different additional types.
- *Move the web enum entirely to `packages/shared`*: Would require moving web-private types (e.g., `UPDATE_GLOBAL_VARS`, `SET_DEPLOYMENT`) out of the web scope; out of scope for this ADR and would risk breaking web-internal consumers not ready for the change.
- *Replace all enum references with bare string literals*: Loses compile-time safety and the established pattern; enums are the contract boundary, not the implementation mechanism.

## Compatibility

- All literal strings preserved exactly: `NODE_EXECUTION_START = "NODE_EXECUTION_START"`, etc.
- `workflowBroadcast` channel `workflow_${runId}` and event `workflow_action`/`workflow_runtime_action` unchanged.
- The `workflow_action` payload `{ type, ...payload }` shape unchanged.
- No HTTP/realtime contract changes.
- Web consumers that import from the web-local enum continue to compile if the re-export/alias is in place; importers that use the shared enum directly are unaffected.

## Test impact

- Tests that reference `apps/web/constants/index.ts`'s `WorkflowEditorActionType` values must be updated to import from the shared package or the re-exported alias in `apps/web/constants/index.ts`.
- Wire-contract tests for `workflowBroadcast` (channel, event strings, payload shape) remain valid unchanged — the literal strings are preserved.
- If any test compares enum member values by package source (e.g., `expect(type).toBe('NODE_EXECUTION_START')` without caring about origin), no change needed; the string value is identical.

## User-visible behavior

**No intended change.** All action type strings are identical; only the import source/origin of the enum definition changes. Rendered UI, realtime visuals, HTTP responses, and execution behavior are unaffected. The only observable effect is that the enum's "home" package shifts from the web-local barrel to the shared contracts barrel, which is an internal refactor.

## Boundary and dependency impact

- **Removed edge**: Web-local `WorkflowEditorActionType` enum definition in `apps/web/constants/index.ts:141-173` as an independent source of execution-type values (reduced to web-private types only).
- **Preserved edge**: `packages/shared/src/constants/index.ts` `WorkflowEditorActionType` enum as the consolidated authority.
- **Changed**: Imports in web components that previously referenced the web-local enum now re-export/alias from shared; the import path changes but the string values are identical.
- **Added**: Re-export/alias layer in `apps/web/constants/index.ts` that re-exports shared `WorkflowEditorActionType` members for web-private types.
- **Public surface**: Wire contracts (`workflow_action`, `workflow_runtime_action`, `NODE_EXECUTION_*`) frozen; no new public surface.

## Migration plan

This ADR is primarily a boundary decision. The migration steps are:

1. **Audit**: Identify all imports of `WorkflowEditorActionType` from `apps/web/constants` across `apps/web/`. Record which values are used and which are shared vs. web-private.
2. **Update `apps/web/constants/index.ts`**: Replace the duplicate execution-type definitions with re-exports from `packages/shared/src/constants`. Keep only web-private types in the local enum.
3. **Update consumer imports**: Change import paths in web components from `../../constants` to the shared path where appropriate, or ensure the re-export alias works. Run `pnpm typecheck` to verify no breakage.
4. **Verify wire contracts**: Run the `workflowBroadcast` contract test to confirm `workflow_action`/`workflow_runtime_action` channel/event strings and `NODE_EXECUTION_*` payload values are unchanged.
5. **Document**: Record this ADR as the consolidated boundary; future additions of new action types should target the shared enum first.

## Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Web-private types accidentally removed during consolidation | Low | Medium (compiler errors, broken UI references) | Step 1 audit explicitly catalogs web-private types; keep them in local enum under the same name |
| Import breakage in web components | Medium | Medium (compilation failure) | Step 3 uses re-export/alias pattern; typecheck gate catches failures; rollback by reverting the constant file |
| Wire strings drift unnoticed | Low | High (live execution visuals break) | Wire-contract test in step 4 asserts exact literal strings; D-01 freezes these strings |