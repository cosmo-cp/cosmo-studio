# Workspace Memory V1 — Release Readiness & Opt-In Evaluation

This document tracks verification evidence, benchmark measurements, evaluation criteria, rollback procedures, and remaining external release gates for **Workspace Memory V1 (WM-01 through WM-12)** in Cosmo Studio.

## Rollout Posture

- **Default state:** Disabled (`WORKSPACE_MEMORY_PREVIEW_ENABLED = false` in `packages/core/types/workspace-memory.ts`, and `workspaceMemory` experimental flag defaults to `false`).
- **Scope:** Studio-only V1. WM-13 and WM-14 are explicitly out of scope.
- **V1 product restrictions:**
  - **Legacy capture:** Messages whose workspace ownership (`registrationId` / `registrationEpoch`) cannot be proven require manual memory creation.
  - **First-turn only:** Memory-assisted context applies only to the first text turn of a new conversation (or an exact retry preserving the saved user message UUID and workspace snapshot).
  - **Tool-free turns:** Tools, attachments, and ACP execution are excluded from memory-assisted turns and AI-assisted draft generation.
- **Rollback behavior:** Turning off the `workspaceMemory` experimental flag (or keeping `WORKSPACE_MEMORY_PREVIEW_ENABLED = false`) disables context dispatch and draft generation while preserving offline management, Markdown export, deletion, and workspace lifecycle protections.

## Benchmarks (Measured)

Run locally via:

```sh
pnpm exec tsx --tsconfig packages/core/tsconfig.json scripts/benchmark-workspace-memory.ts
```

Environment: `darwin` `arm64`, Node `v26.14.0`, in-process PGlite (`createTestDb`), 20 iterations per scenario, measured `2026-12-26T05:39:28.792Z`.

Thresholds at 1,000 entries: search p95 ≤ 300 ms, overview p95 ≤ 500 ms.

| Entries | Concurrency | Search p50 (ms) | Search p95 (ms) | Overview p50 (ms) | Overview p95 (ms) | RSS Δ (MB) | Heap Δ (MB) | CPU (ms) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 1 | 0.49 | 0.64 | 1.03 | 1.43 | 1.56 | 4.57 | 67.79 |
| 0 | 4 | 1.65 | 1.99 | 3.85 | 4.21 | 3.86 | 9.00 | 187.04 |
| 1,000 | 1 | 1.69 | **2.11** | 1.20 | **1.47** | 0.66 | 7.96 | 85.57 |
| 1,000 | 4 | 6.48 | **6.85** | 4.55 | **4.93** | 3.56 | 17.61 | 308.64 |
| 10,000 | 1 | 11.50 | 17.94 | 2.65 | 6.45 | 0.09 | 7.05 | 318.61 |
| 10,000 | 4 | 44.33 | 62.54 | 9.28 | 21.31 | 0.11 | -10.88 | 1215.74 |

## Assisted Generation Evaluation

- Credential-free deterministic CI fixture: `packages/backend-common/services/workspace-memory/__fixtures__/evaluation-scenarios.json`
- Coverage: 100 labelled scenarios (50 local model class, 50 remote model class) testing contradictions, failed work, prompt injection attempts, stale evidence, secrets, and clean handovers/briefs.
- Deterministic policy & validator gate (`evaluation.test.ts`): ≥ 95% classification/accuracy threshold enforced in CI without live provider credentials.
- **Note:** Live-credential accuracy benchmarks against real local and external model endpoints require provider credentials and remain a pre-GA external gate.

## CI Gates

`.github/workflows/build_pr.yml` preserves the required `PR checks (ubuntu-latest)` job name and the conservative Markdown CI policy (`python3 -B .github/ci/test_markdown.py`), and enforces:

1. `pnpm --filter core run db:check` — verifies Drizzle schema and migration consistency.
2. `pnpm run generate-api && git diff --exit-code` — verifies generated contracts, HTTP clients, preload bindings, and HTTP manifest are clean.
3. `pnpm run typecheck`, `pnpm run lint`, `pnpm run format:check`, and `pnpm run test:coverage`.
4. Sequential `pnpm run build:http` before `pnpm run package` (since both share `apps/cosmo-web/out/`).

## Upgrade, Backup, Restore & Rollback Rehearsal Checklist

Run on each supported OS before lifting the opt-in preview gate:

| Step | macOS | Windows | Linux |
| --- | --- | --- | --- |
| Fresh startup migration (`0056_sweet_marvel_boy`) | Covered via PGlite tests | Pending runner | Pending runner |
| Populated DB upgrade + repeated startup | Covered via `WorkspaceMemoryMigrations.test.ts` | Pending runner | Pending runner |
| Backup database directory while closed, restore, verify entries & exports | Pending packaged rehearsal | Pending runner | Pending runner |
| Disable `workspaceMemory` flag (rollback): verify chat/ACP/tasks unaffected & management/export preserved | Pending packaged rehearsal | Pending runner | Pending runner |
| Electron + HTTP E2E flows (first use, save, restart, correction, provider switch, review, Start fresh) | Unit/RTL covered; full packaged E2E pending | Pending runner | Pending runner |
| Four Power Mode panel isolation, keyboard focus, narrow viewport, light/dark screenshots outside Git | Pending visual QA | Pending runner | Pending runner |

## Four-Week Opt-In Pilot Plan

1. **Week 1 (Internal baseline):** Keep flag off for 2 days to capture baseline chat latency, error rate, and PGlite size. Enable opt-in for internal engineers on macOS/Linux/Windows using local + external models.
2. **Week 2 (Management & capture):** Measure capture success/cancellation rate, secret-scanner blocks, search/overview latency, and export usage.
3. **Week 3 (Dispatch & assisted drafts):** Measure turn review approval vs Start fresh vs cancel rates, draft acceptance vs edit/dismissal rates, and zero unintended transmissions.
4. **Week 4 (Decision gate):** Review p95 latencies, live-model 100-scenario accuracy (≥ 95%), cross-OS backup/restore/rollback sign-offs, and defect backlog before proposing GA default enablement.

## Remaining External Gates

The following items cannot be completed purely within this local macOS workspace and must be completed before removing the opt-in flag:

- Windows and Linux packaged build, upgrade, backup/restore, and rollback rehearsals.
- Live-credential 100-scenario evaluation runs per supported model class (≥ 95% accuracy/classification thresholds).
- Opening/monitoring the GitHub PR and required GitHub Actions checks (this environment does not have `gh` CLI installed).
- Visual QA screenshots saved outside Git for light/dark themes, narrow layouts, and four Power Mode panels.
