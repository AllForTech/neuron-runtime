# T-312-ADR-Versioned-deployment-persistence.md

- Status: proposed
- Date: 2026-12-01
- Owners: architect
- Related tasks: T-207, RT-01.1, RT-03.3

## Context

### Observed structure (source evidence)

- `[T-207:15] packages/runtime/src/types/index.ts:7-21`, `apps/api/src/application/execute-workflow.use-case.ts:17-26`, `apps/api/src/schemas/deployment.ts:6-16`, `packages/shared/src/utils/execution.ts:15-23` — the runtime graph node/edge types, execute workflow command, deployment payload schema, and execution utilities all operate on graph definitions without version tracking.

- `[T-207:20] apps/web/types/index.ts:5-8,74-85, constants/index.ts:141-164` — web-local `WorkflowEditorActionType` enum and `Execution`/`RuntimeState` types reference deployment graphs without version metadata.

- `[T-200:17] packages/db/src/realtime/workflowBroadcast.ts:3-24` — realtime broadcast dispatches on `workflow_${runId}` with `workflow_action` event; payload includes `{ type, ...payload }` but no version identifier.

- `[T-200:17] packages/db/src/schemas/deployedWorkflows.ts:1-27` — the `deployed_workflows` table stores `nodes`/`edges` as jsonb but has **no version field**. The table structure is: `id`, `workflowId`, `nodes` jsonb, `edges` jsonb, `userId`, `secretKey`, `name`, `private`, `isActive`, `createdAt`, `updatedAt`.

- `[T-200:17] packages/db/src/schemas/workflowVersionSchema.ts:1-32` — a `workflow_versions` table already exists with `id`, `workflowId`, `versionNumber`, `nodes` jsonb, `edges` jsonb, `createdAt`. This table is defined but not yet connected to the deployment persistence flow.

### Constraints and forces

- **Container-first deployment model (D-09)** requires graph versioning to support rolling updates and rollback of containerized workflow payloads.
- **Rollback/reject of older payload versions (RT-03.3)** depends on being able to identify which version of a graph is currently deployed and to switch to a prior version.
- The `workflow_versions` table schema exists but is not wired into the deployment save/load cycle.
- Backward compatibility must be preserved for existing deployed workflow records that lack a version field.
- The `deployPayloadSchema` in `apps/api/src/schemas/deployment.ts:26-55` validates incoming deployment payloads but does not include a version field.

## Decision

The versioned deployment persistence strategy will use the existing `workflow_versions` table as the authoritative source for deployment graph versions. The `deployed_workflows` table will be extended to reference the current version via a `currentVersionId` foreign key. On migration and going forward:

1. **New deployments**: When a workflow is saved, the graph nodes/edges are stored in a new `workflow_versions` record with an incrementing `versionNumber`, and `deployed_workflows.currentVersionId` points to that version record.

2. **Existing deployments**: A migration script will retroactively populate `workflow_versions` from existing `deployed_workflows.nodes`/`edges` jsonb data, assigning `versionNumber` 1, and set `deployed_workflows.currentVersionId` to the new version record.

3. **Version-aware read path**: The workflow execution and realtime broadcast paths will read the graph from `workflow_versions` joined via `deployed_workflows.currentVersionId`, ensuring all downstream consumers operate against a versioned graph.

4. **Rollback/reject**: To reject or rollback a deployment, the system will decrement `deployed_workflows.currentVersionId` to point at a prior version record, or insert a new version with an intermediate `versionNumber`.

The `workflow_versions` table (`id`, `workflowId`, `versionNumber`, `nodes` jsonb, `edges` jsonb, `createdAt`) becomes the single source of truth for deployment graph state, while `deployed_workflows` retains its role as the deployment registry with the version link.

## Alternatives considered

- **Add a `version` column directly to `deployed_workflows`**: This would only support a single version per workflow and cannot represent history. Rejected because RT-03.3 requires multi-version rollback support.

- **Ignore the existing `workflow_versions` table and create a new persistence scheme**: Rejected because the table already exists with the correct schema (`versionNumber`, `nodes`, `edges`, `createdAt`). Re-creating it would duplicate effort and break existing migrations.

- **Store version history as a separate unlinked table**: Rejected because there would be no enforced connection between `deployed_workflows` and its versions, leading to potential drift and loss of referential integrity.

- **Keep versioning out of the database and manage it solely in application memory**: Rejected because version tracking must survive process restarts and be queryable via the database for rollback operations.

## Compatibility

- **Backward compatibility**: Existing `deployed_workflows` records without `currentVersionId` will be handled by the migration script that populates `workflow_versions` and sets the link. New records will always have the link.
- **API contract**: The `deployPayloadSchema` will be extended optionaly to include a `version` field for explicit versioning on save, but the absence of a version will default to the migration-assigned version. No existing fields are removed or changed.
- **Realtime broadcasts**: The `workflow_action` event payload shape is unchanged; a `versionNumber` field may be added optionally but is not required for the event contract.
- **Runtime graph types**: `RuntimeGraphNode` and `RuntimeGraphEdge` in `packages/runtime/src/types/index.ts:7-21` are unchanged; the versioned read path feeds the same graph shape into the runtime.

## Test impact

- Add migration validation tests that verify `workflow_versions` records are created in lockstep with `deployed_workflows` records after the migration script runs.
- Add unit tests for the version-aware read path that verify the correct graph is fetched via `currentVersionId`.
- Add integration tests for the rollback/reject path that verify `currentVersionId` can be updated to point at a prior version.
- Ensure existing deployment schema tests still pass with the optional `version` field in `deployPayloadSchema`.

## User-visible behavior

- **No intended change** to the rendered UI or HTTP contract for existing workflows. The version tracking is transparent to the frontend.
- **Rollback capability**: Users (or authorized operators) can reject a deployment payload and revert to the prior version via a new API endpoint that updates `deployed_workflows.currentVersionId`.
- **Version-aware realtime events**: Realtime action events may optionally include the version number, allowing clients to detect when the deployed graph has changed.
- **Audit trail**: Each deployment creates a new `workflow_versions` record with a timestamp, providing an audit trail of graph changes.

## Boundary and dependency impact

- **Added edge**: `deployed_workflows` → `workflow_versions` via foreign key `currentVersionId → workflow_versions.id`.
- **Preserved edge**: `workflow_versions` → `workflows` (existing foreign key, unchanged).
- **Removed ambiguity**: The `deployed_workflows.nodes`/`edges` jsonb will no longer be the sole source of the deployment graph; the authoritative source becomes `workflow_versions`.
- **New dependency**: The execution use case and realtime broadcast will depend on joining `deployed_workflows` with `workflow_versions` to obtain the current graph version.
- **Public surface**: The `DeployedWorkflow` type may optionally include a `versionNumber` field derived from the linked `workflow_versions` record.

## Migration plan

Each step keeps the system working and is independently revertible.

1. **Create the migration script**: Write a script that iterates all `deployed_workflows` records, inserts a corresponding `workflow_versions` record with `versionNumber = 1` and the existing `nodes`/`edges` jsonb, and sets `deployed_workflows.currentVersionId` to the new version ID. Run against staging first.

2. **Add `currentVersionId` column to `deployed_workflows`**: Add a nullable `uuid` column `currentVersionId` with a foreign key constraint to `workflow_versions.id`. Deploy this schema change in a backward-compatible way (no NOT NULL constraint yet).

3. **Update the deployment save flow**: Modify the API endpoint that saves a deployed workflow to (a) insert a new `workflow_versions` record with the graph and incrementing `versionNumber`, (b) set `deployed_workflows.currentVersionId` to the new version ID. Deploy with feature flag.

4. **Update the execution read path**: Modify the workflow execution use case and realtime broadcast to read the graph from `workflow_versions` joined via `deployed_workflows.currentVersionId` instead of reading `deployed_workflows.nodes`/`edges` directly. Deploy and verify graph content is identical.

5. **Make `currentVersionId` non-nullable**: Once all existing records are migrated, alter `deployed_workflows.currentVersionId` to NOT NULL. This is the point of full version adoption.

6. **Add rollback API endpoint**: Implement an API endpoint that updates `deployed_workflows.currentVersionId` to point at a prior version record. Add integration tests. No database schema changes required beyond steps 2–5.

## Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Migration script misses records or creates inconsistent state | Low | High (lost deployments, broken rollback) | Run migration in a transaction; verify count match before/after; keep a reversion script. |
| `currentVersionId` foreign key causes deployment save failures if `workflow_versions` row is missing | Medium | Medium | Keep the FK nullable during transition; the migration script guarantees linkage; add defensive checks in the save flow. |
| Version number drift between `deployed_workflows` and `workflow_versions` | Low | Medium | Enforce that every save creates exactly one `workflow_versions` row and updates `currentVersionId` atomically. |
| Read path still reads from `deployed_workflows.nodes`/`edges` by mistake | Medium | Medium (stale graph) | Add an integration test that asserts the graph fetched via the version-aware path matches the deployed workflow's graph. |
| Rollback to a prior version leaves the system in an inconsistent state if the prior version's graph is corrupted | Low | High | Prior versions are read-only after creation; validate graph integrity (node/edge counts) before allowing rollback. |

## Verification

- **Read-only evidence**: All claims above were checked against the cited source lines (`packages/db/src/schemas/deployedWorkflows.ts:1-27`, `packages/db/src/schemas/workflowVersionSchema.ts:1-32`, `apps/api/src/schemas/deployment.ts:6-55`, `packages/runtime/src/types/index.ts:7-21`).
- **Migration validation**: After step 1, `SELECT count(*) FROM deployed_workflows` must equal `SELECT count(*) FROM workflow_versions`. After step 5, every `deployed_workflows.currentVersionId` must reference a valid `workflow_versions.id`.
- **Integration tests**: `pnpm test` must pass the deployment versioning suite; the rollback API must return the prior graph correctly; the execution use case must fetch the graph from `workflow_versions` and produce identical results.
- **Boundary greps**: Zero direct reads of `deployed_workflows.nodes`/`edges` outside the migration script and the updated save/read flows.