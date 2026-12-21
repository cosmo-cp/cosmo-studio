# `apps/cosmo-desktop/src` — Electron main process

This file applies under `src/`. Follow the [desktop guide](../AGENTS.md) for workspace conventions.

## Placement and boundaries

- `index.ts` owns startup, window lifecycle, the `app://bundle` protocol, and desktop database initialization. `external-window-handler.ts` owns external window handling. Keep Electron-specific adapters in `platform/` and `services/`, and register bindings in `inversify.config.ts`.
- Shared controllers and runtime orchestration belong in [backend-common](../../../packages/backend-common/AGENTS.md); domain logic and persistence belong in [core](../../../packages/core/AGENTS.md). Coordinate shared dependency bindings with the HTTP container.
- `ipc/index.ts` registers decorated handlers, validates arguments against their schemas, and appends the Electron event as the final handler argument. HTTP handlers receive only validated arguments. Keep IPC registration centralized and do not require an Electron event in HTTP-shared handlers. Follow the backend-common guide for controller schemas and API generation.
- Preserve `contextIsolation: true`, `nodeIntegration: false`, the restricted preload bridge, and the `app://bundle` protocol's path checks. Keep secrets and sensitive content out of renderer payloads and logs; use the injected secret store and the main-process logger in `logger.ts`.
- Bind MCP OAuth browser launches in the desktop container. The main process opens the consent URL produced by the OAuth service after the validated sign-in request.

## Runtime assets

- Electron stores its database under `app.getPath('userData')`: development requires `DATABASE_NAME`, while packaged builds use `database`. Core owns schema and migration changes.
- Forge and the main Vite configuration bundle the main process, copy core migrations to `.vite/build/migrations/core`, and keep PGlite external; Forge copies the required `@electric-sql` packages. The window loads `.vite/preload/index.cjs` and the packaged renderer from `.vite/renderer/main_window`; `NextPlugin` copies the renderer export there before packaging.

## Verification

Test IPC registration and validation, runtime adapters, and startup or protocol behavior affected by a change with mocked Electron APIs. Cover shared controller and streaming behavior in backend-common and the affected runtime entry points. Follow the desktop and repository verification workflows, including the package build for changes to runtime assets or packaging.
