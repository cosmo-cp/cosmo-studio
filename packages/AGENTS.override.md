# `packages/` — shared workspace guide

This file applies under `packages/`. Follow the repository guide and the relevant workspace guide for implementation and verification details.

## Package boundaries

- [core](core/AGENTS.md) owns domain logic, DTOs, persistence, provider configuration, and platform interfaces. Keep it independent of app workspaces and `backend-common`; use injected interfaces for runtime-specific capabilities and `getCoreLogger()` for logging.
- [backend-common](backend-common/AGENTS.md) owns shared renderer-facing controllers, IPC metadata, feature flags, and runtime orchestration used by Electron and HTTP. Keep runtime-specific implementations in the corresponding app; shared desktop streaming controllers may use type-only Electron imports.
- [contracts](contracts/AGENTS.md) owns the browser-safe API surface and HTTP clients. Most contracts and feature clients are generated; `http-api/common.ts` is handwritten. Keep Node and Electron runtime imports out of this package.
- [guardrails](guardrails/AGENTS.md) owns the independent guardrails engine, rules, and matching primitives. Core integrates it with persisted settings and model calls.

Keep transport DTOs serializable and use type-only imports where the renderer needs types. Do not expose secrets in renderer-facing views or logs. Electron and HTTP supply their own platform bindings; do not assume encrypted database rows can move between their data directories.

For schema changes, API generation, and package-specific tests, follow the owning workspace guide. Shared changes may require coordinated bindings and tests in both runtime apps.
