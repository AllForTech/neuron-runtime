# User decisions for the refactor initiative (2026-11-19)

Recorded from explicit user answers via the question tool. These decisions override
research recommendations where noted.

| ID | Decision point | User choice | Consequence |
|---|---|---|---|
| D-01 | Compatibility policy | Preserve contracts, fix bugs | Freeze HTTP routes, response shapes, realtime channel/event strings, and execution behavior. Internal correctness/security fixes allowed. (The `useWorkflowEditor` context shape was later explicitly unfrozen by D-05.) |
| D-02 | Security handling | Phase 0 blockers | Critical security fixes and tests land before structural refactoring; they block acceptance. |
| D-03 | Missing runtime spec | Repoint AGENTS.md + track docs | Update AGENTS.md:26 to reference `context/NEURON_ENGINE.md`; force-add the `context/*.md` docs so the mandate is satisfiable and versioned. Fix malformed `.gitignore` negation if needed. |
| D-04 | Refactor scope | Full phased program | All phases in scope: safety harness, security blockers, runtime/application boundaries, Zustand frontend migration, dedup/dead-code removal, web→DB decoupling, tooling/CI, and design-token cleanup last. |
| D-05 | Zustand integration | Direct migration of consumers | Replace the editor React context with Zustand stores and migrate all consumers in-phase. HTTP/realtime contracts stay frozen; internal context shape is deleted, not preserved. Overrides T-003 D4, steps 6-7, invariant 13. |
| D-06 | Completed-task checklist | Ledger only | `.agents/ledger.yaml` is the source of truth for completed work. Do not create or maintain a separate root `TODO.md`. |
| D-07 | ReactFlowProvider topology | Approve single provider | T-123 may remove the duplicate provider and make fitView/setNodes/template insertion target the visible canvas. This is an approved user-visible bug fix. |
| D-08 | Library button behavior | Approve panel fix | T-123 may make the currently inert Library button open the registered Graph Navigator panel. |
| D-09 | Deployment posture | Container-first | Complete deployment with a production Dockerfile, local Compose stack, health/readiness endpoints, and a release path. Kubernetes/Helm and registry publish are deferred until a target is approved. Supersedes old plan non-goal "no deployment work". |
| D-10 | Local authentication | Dev auth adapter | Add a dev-only auth adapter behind an env flag so local-first development works without a cloud account; production Supabase behavior stays unchanged. |
| D-11 | Public deployment execution | Keep public with controls | Preserve unauthenticated execution for deployments explicitly marked public; add per-deployment/IP quotas, audit logging, payload limits, and visibility rules before security sign-off. |
| D-12 | Remediation authority | Autonomous bounded batches | After TODO.md is written and reviewed, proceed task-by-task with bounded leases, tests, specialist reviews, and commits; pause only for newly discovered material ambiguities. |
| D-13 | Theme handling | Add light tokens | Implement a complete designed light theme with semantic OKLCH tokens and a working toggle; do not remove the toggle. |
| D-14 | Copy/layout/features | Improve and add | Improve wording, microcopy, and layouts; add new features where they close real gaps; do not limit work to defect repair. |
| D-15 | Render/resource discipline | Strict | Treat rerender, state-subscription, timer/listener cleanup, and resource-consumption issues as first-class acceptance criteria with tests and measurements. |
| D-18 | Execution-log PATCH access | Internal-only | Gate `PATCH /logs/:logId` to the `internal_runtime` role and strictly validate payloads; update the T-300 owner-PATCH test accordingly. |
| D-19 | Public execution defaults | Conservative | Explicitly-public deployments only; 60 requests/min per IP and per deployment; 1MB payload cap; audit every public execution. |
| D-20 | Side-effecting GET route | Keep unchanged | Preserve the frozen GET execution route and response contract; add throttling, auditing, and validation as compensating controls only. |
| D-21 | Inline comments | Change or remove as needed | Agents may change or remove inline comments they encounter during leased work. Out-of-lease comments still require a bounded task and lease. |

## Notes

- D-05 supersedes the compatibility portion of D-01 that mentioned the `useWorkflowEditor`
  context shape. That context is an internal contract, not an external one.
- D-16 (2026-11-28): the user explicitly requested a root `TODO.md`. This supersedes D-06 for
  this initiative; `.agents/ledger.yaml` remains the task-state source of truth, while `TODO.md`
  is the human-readable audit and remediation backlog.
- D-17 (2026-11-28): the user explicitly authorized database schema/table changes and new
  features, superseding the old implementation-plan non-goal "No database schema migration".
  All schema work must still use reviewed, backward-compatible migrations.
- D-18..D-20 (2026-11-29): user answered the three P0 clarification questions. D-18 unblocks
  T-304; D-19 supplies SC-02 quota/visibility defaults; D-20 keeps the GET execution route frozen
  under D-01 while allowing compensating controls.
- D-21 (2026-11-29): agents may change or remove inline comments encountered in leased files;
  this does not waive exclusive write leases or permit editing out-of-lease files.
- Architecture ADRs: `.agents/decisions/T-003-architecture.md`,
  `.agents/decisions/T-007-zustand-frontend.md`.
