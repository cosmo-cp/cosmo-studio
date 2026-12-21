# Cosmo Desktop agent guide

Follow the [repository agent guide](../../AGENTS.md). Read the [main process override](src/AGENTS.override.md) or the [preload override](preload/AGENTS.override.md) when working in those directories.

## Where changes belong

- Use `src/index.ts` for Electron startup, window lifecycle, and the `app://bundle` protocol. Register desktop bindings in `src/inversify.config.ts` and keep IPC registration in `src/ipc/index.ts`.
- Use `src/platform/` and `src/services/` for adapters that require Electron APIs, such as secret storage and folder picking.
- Keep shared controllers and runtime orchestration in [backend-common](../../packages/backend-common/) and domain logic and persistence in [core](../../packages/core/). The renderer lives in [cosmo-web](../cosmo-web/).
- Use `forge.config.ts` and the main and preload Vite configs for desktop packaging. The main build copies `packages/core/migrations/` into `.vite/build/migrations/core`. Keep the renderer export, preload output, and bundled migrations available at the paths used by startup.
- Linux RPM make and release jobs use Ubuntu 24.04 because electron-installer-redhat's default spec is incompatible with newer RPM build directory layouts. Revisit this pin when the upstream installer fixes the issue.

## Renderer boundary and generated APIs

- Keep `contextIsolation: true` and `nodeIntegration: false`. Expose narrowly scoped capabilities through `preload/index.ts` as `window.api`. Keep raw IPC, Node APIs, and secrets inside the runtime.
- Define shared RPC methods with Zod tuple schemas in [backend-common controllers](../../packages/backend-common/controllers/). Register new controllers with `TYPES.Controller`, then run `pnpm run generate-api` from the repository root. Make generated API changes through controllers and the generator.
- Keep Electron-only events on the centralized IPC path. An Electron event is available as the last parameter on desktop, while shared HTTP handlers receive the validated arguments alone.
- Register desktop file access on the owning window's `WebContents`. `src/ipc/local-file.ts` validates the sender and URL. `src/ipc/file-preview.ts` uses the message's saved workspace when available, confirms files outside the permitted workspace, and serves bounded UTF-8 or image chunks through a cancellable reader. Scope message lookup to the chat and require the saved directory to remain registered.
- `src/ipc/workspace-tree.ts` lists one directory at a time within the preview workspace. Keep directory traversal scoped to the canonical workspace and skip symbolic links and Git internals.
- `src/ipc/workspace-git.ts` exposes read-only Git status and on-demand patches for the preview workspace. Resolve the workspace for both sidebars with the same chat and message lookup as the file preview. Keep saved turn diffs on the separate message API.

- Use the generated preload RPC client for Power Mode layout reads and revision-checked writes.

## Development checks

- Copy `.env.example` to `.env` in this workspace, then run `pnpm run dev:electron` from the repository root to launch the renderer and Electron. `DATABASE_NAME` names a development database directory under Electron's user data path.
- If the Next.js development server is already running, run `DATABASE_NAME=cosmo-dev pnpm --filter cosmo-desktop run start` from the root to launch Electron.
- Run `pnpm --filter cosmo-desktop test` from the root for desktop tests. Cover registration and validation for IPC changes, exposed capabilities for preload changes, and OS adapter behavior with mocked Electron APIs.
- Run `pnpm run package` from the root to verify changes to the production renderer URL, packaging, preload, or runtime assets. The root task builds the Electron renderer export before invoking Forge.

Keep chat task management scoped to the registered chat workspace. Tools can propose changes. Only an explicit confirmation may consume the server-held review ID. Preserve atomic version checks and keep execution separate.

Use the isolated manage-tasks Electron fixture to verify sequential execution.

Keep notification events tied to backend decisions and settled attempts. Use the generated inbox API for both transports. Keep external copy generic and navigation separate from execution.

Use a fresh database for the task views Electron fixture. It seeds long tasks to check scrolling.

Keep notification settings window-scoped and argument-free. Only Electron selects the native panel. Preserve manual browser and desktop instructions.
