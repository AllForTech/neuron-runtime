# T-206 — Performance and resource audit

- Agent role: `performance`
- Status: done; sign-off required for later changes to listed paths
- Scope: runtime execution loop, trace/log volume, DB/query paths, frontend rendering/state, bundle/build config, resource bounds
- Mode: READ-ONLY, no lease, no edits

## Summary
Three reproducible signals: (1) a 1 ms default timeout makes unconfigured nodes fail immediately and leaves underlying work running; (2) ~7.3 console calls and 2 realtime events per executed node; (3) 0.79–0.97 ms per `logger.debug` call for a 25 KB payload even with console suppressed. Landing mounts all four scenes and updates React state per animation frame/mousemove. Timing variance ~7× means smaller deltas are inconclusive on this host.

## Evidence (file:line)
- `packages/runtime/src/utils/executionHelpers.ts:5-16` defaults `timeoutMs = 1`, never clears timer; `executionPolicy.ts:13-14` returns `undefined`; `nodeRunner.ts:41-49,62-70` maps to `"timeout"`.
- `packages/runtime/src/execution/runtime.ts:82-103,105-194,196-227` — fan-out, per-node logging, duplicate failure emits, raw console at `:213-215`.
- `packages/shared/src/utils/logger.ts:48-64,81-99,133-141` — unconditional recursive redaction, `console.dir({depth:null})`.
- `apps/api/src/engine/services/executionLogger.ts:5,25-26` — module-level map never deleted; `execute-workflow.use-case.ts:66-69`, `WorkflowRealtimeEventSink.ts:18-22`, `workflowBroadcast.ts:5-11`, `realtime-execution.projector.ts:24-35`.
- DB: `execution.repository.ts:33-42,146-167`, `execution.logs.repository.ts:27-41`, `executionSchema.ts:21-47`, `executionLogSchema.ts:49-55`, `VaultService.ts:5-27`.
- Frontend: `app/page.tsx:15-50`, `useSceneRuntime.tsx:38-69,126-141`, `SceneView.tsx:64-75`, `background-floating-particles.tsx:24-42,52-99`, `background.tsx:20-32,53-80`, `DashboardContext.tsx:135-141`, positive memoization at `useReactFlowView.tsx:22-30`.
- Resource limits: `apps/api/src/index.ts:24` (no JSON body limit), `:34,42` public rate limit, `execution.route.ts:24` no auth rate limit; `node-transform/execution.ts:6-8,39-92,102-117` bounded isolate.
- Bundle duplicates: `apps/web/package.json:50,62-66,75` (reactflow + @xyflow, framer-motion + motion, lodash + lodash.debounce).

## Commands and exact outcomes
- Environment: Linux 4 CPUs, 7.6 GiB RAM, Node v20.19.5, pnpm 9.0.0.
- `runWithTimeout(..., undefined)` 3 reps → `REJECTED "Execution timeout"` at 11.73/2.09/1.34 ms with `underlyingFinished=false`; explicit 1000 ms → `RESOLVED "done"` at 25.68/25.32/25.77 ms; underlying work finished 60 ms after rejection.
- 20-node Runtime chain, 3 reps → deterministic `console.log=103`, `console.dir=43`, `sink.emit=40`; timings 17.71/29.01/4.02 ms.
- `logger.debug` with 25,781-byte payload, 200 calls → 194.58/158.57/175.48 ms (0.793–0.973 ms/call).
- Not run (mutating/unavailable): `next build`, DB `EXPLAIN ANALYZE`, browser traces, load tests; no browser/load tooling installed.

## Acceptance
T-008 audit acceptance met. Future change sign-off required for runtime loop, log/realtime sink, execution repositories, landing page/scene/background, dependency/bundle changes.

## Findings
1. BLOCK: 1 ms default timeout; underlying work not cancelled; no `clearTimeout`.
2. Log/event amplification scaling with payload size.
3. Unbounded growth: `executionOrderMap`, semaphore waiter queue, `Promise.all` fan-out.
4. DB risks needing EXPLAIN: eager log loading, missing composite/single-column indexes on hot predicates.
5. Frontend render risk: all scenes mounted, rAF state updates, mousemove state per event, 40 infinite particles, full-viewport `feTurbulence`, two priority images.
6. Bundle/build risk: duplicate libraries, no analyzer, `ignoreBuildErrors`.
7. Resource limits: no JSON body limit; authenticated execution unthrottled.
8. Security handoff: resource-exhaustion verdict belongs to security (see T-205).

## Pre-existing errors
1 ms timeout defect, malformed start scripts, `ignoreBuildErrors`, full execution arrays logged, swallowed exceptions, duplicate `node.failed` events (test-pinned).

## Changes / commit
No changes made; nothing to commit.

## Next safe action
Capture bundle/DB/browser/load baselines under a lease before optimizing; fix timeout and log amplification with characterization tests; obtain architect ruling on fan-out/semaphore bounds and security ruling on resource exhaustion.
