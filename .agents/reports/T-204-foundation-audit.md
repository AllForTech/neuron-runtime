# T-204 — Foundation, infrastructure, and deployment audit

- Agent role: `foundation`
- Status: done; proposal only (`needs_review`)
- Scope: infrastructure, deployment, CI/CD, local-first workflow, DB lifecycle, observability, secrets/env, production readiness
- Mode: READ-ONLY, no lease, no edits

## Summary
Contract requires portable workflow export and a runtime deployable to containers/Kubernetes/edge/self-hosted (`context/NEURON_ENGINE.md:55-66,256-309`). Actual repo has no buildable standalone deployment artifact, no workflow export, no container definition, no Compose stack, no `.env.example`, no backup/restore or rollback path, and no release pipeline. User has since approved container-first posture and a dev auth adapter.

## Evidence (file:line)
- Required foundation: `AGENTS.md:185-191,582-590,615-620,645-656`; `context/NEURON_ENGINE.md:55-66,256-286,290-309,365-381`.
- Toolchain/CI: `package.json:4-13,15-26`, `turbo.json:4-18`, `pnpm-workspace.yaml:1-5`, `.github/workflows/ci.yml:3-44` (main-only, floating action tags, no permissions block, no deploy job).
- Absence evidence: tracked-file query for `infra/**`, `scripts/**`, `Dockerfile*`, `*compose*.{yml,yaml}`, `.env.example` returned only `.github/workflows/ci.yml`.
- Runtime/deploy: `apps/api/package.json:7-12`, `apps/api/tsup.config.ts:3-19`, `apps/api/src/index.ts:21-23,60-78`, `apps/api/src/routes/deployment.route.ts:4-7`, `packages/client/src/deployments.ts:1` (empty), `packages/runtime/package.json:5-16` (no bin/files/CLI).
- DB/env: `packages/db/src/client.ts:6-13`, `drizzle.config.ts:5-13`, `package.json:13-18`, `migrate.ts:7-20`, `migrations/0001_awesome_nuke.sql:1`, `.gitignore:8-15`, `packages/auth/src/utils/index.ts:4-8`, `apps/web/lib/utils.ts:30`.
- Observability: `packages/shared/src/utils/logger.ts:66-99`; raw logging bypass at `deploy.workflow.controller.ts:18,75-79,86,97,109,128,150,186,210` and `packages/runtime/src/execution/runtime.ts:213-215`.

## Commands and exact outcomes
- `git ls-files 'infra/**' 'scripts/**' 'Dockerfile*' '*compose*.yml' '*compose*.yaml' '.env.example' '**/.env.example' ' .github/workflows/*'` → `.github/workflows/ci.yml` only.
- Python JSON parse of 7 manifests → `JSON_OK 7`.
- Python YAML parse of CI → `YAML_OK jobs=build`.
- `node -v && pnpm -v` → `v20.19.5`, `9.0.0`.
- Context7 consulted: Docker Compose healthcheck/dependency shape, GitHub Actions permissions/concurrency, Drizzle migrations, Docker build best practices.
- Not run: Docker, `gh`, build/test/lint/typecheck (mutating/artifact-producing), secret reads.

## Acceptance
Infrastructure gaps with citations/absence evidence: met. Trade-offs and approval decisions: met. No implementation: met.

## Findings and proposal
- Container-first artifact: Dockerfile for API+runtime, Compose for local Postgres/API/web, pinned images, healthchecks, named volumes, non-root user, resource limits, no exposed prod DB port.
- Local-first: root `.env.example` with placeholders for all referenced env vars; dev auth adapter behind env flag (user-approved D-10).
- DB lifecycle: one authoritative migrate command, deploy-time migration step, documented forward-fix rollback policy, `pg_dump`/`pg_restore` backup scripts, journal/SQL presence check in CI; no destructive DB operations in PR CI.
- CI/CD: least-privilege `permissions`, `concurrency`, frozen lockfile, pinned actions, separate validate/artifact/container jobs, tag-gated release only after approval.
- Release/rollback: semver tags, checksums, immutable image tags, redeploy-previous rollback.
- Observability: `/healthz` and `/readyz`, route raw console through redacting logger, env-driven CORS allowlist.
- Recommended against: Kubernetes first, Redis without need, tunnel tool without approval, SBOM/signing as blockers.

## Pre-existing errors
Malformed `start` script, wrong start path, missing `.env.example`, wildcard CORS, swallowed fatal events, `ignoreBuildErrors`, CI permissions/tag drift, unreferenced migration runner, irreversible `0001`, duplicate lockfile, tracked `packages/shared/.env.local` (contents not read), raw logging bypasses.

## Changes / commit
No changes made; nothing to commit.

## Next safe action
Grant a foundation lease for phase 1 (`infra/**`, `scripts/**`, `.github/workflows/**`, root `.env.example`) plus separately owned app files for health endpoints/CORS/logging; require security and reviewer sign-off before acceptance.
