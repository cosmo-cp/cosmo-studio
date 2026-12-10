# `apps/cosmo-desktop/preload` — preload security boundary

This file applies under `preload/`. Follow the [desktop guide](../AGENTS.md) for workspace conventions.

## Boundary and ownership

- `index.ts` exposes the generated `rpcApi` and desktop file capabilities as `window.api` through `contextBridge`. The renderer's `Window.api` type combines `CosmoApi` and `DesktopApi` via `apps/cosmo-web/src/globals.d.ts`.
- Expose minimal, serializable capabilities. Never expose raw `ipcRenderer`, Node or Electron modules, or secrets. Do not add window globals unless explicitly required.
- Renderer input is untrusted: shared controller handlers must validate inbound arguments with Zod at the runtime boundary. See the [backend-common guide](../../../packages/backend-common/AGENTS.md).
- `rpc-api.ts` and `api/*.ts` are generated. Change controllers or `scripts/generate-api.ts` / `scripts/generate-api-lib.ts`, run `pnpm run generate-api` from the root, and review the shared contracts, HTTP clients, and RPC manifest as well. `packages/contracts/http-api/common.ts` is handwritten.
- Use `electron-log/renderer` for preload logging and keep secrets and sensitive content out of logs.

## Verification

Test changes to the exposed API shape, argument forwarding, and security boundary in the desktop preload tests. Check renderer types and run the relevant contracts tests when changing the shared API. Follow the desktop and repository verification workflows, including the package build for preload changes.
