# Architecture

Cosmo Studio is a dual-runtime application with a static-exported Next.js UI. It can be packaged as an Electron desktop app or built as a local NestJS HTTP service from the same renderer, controller, streaming, and core code.

## High-level diagram

```mermaid
flowchart LR
  subgraph Renderer["Next Renderer"]
    UI["Components"]
    Zustand["Zustand store"]
    Swr["Feature SWR hooks"]
    UiState["Renderer-only slices"]
    DataSource["Resolved app data source"]
    ChatTransport["ChatTransport"]
    UI --> Zustand
    UI --> Swr
    Zustand --> UiState
    Swr --> DataSource
    UI --> ChatTransport
  end

  subgraph Electron["Electron target"]
    Preload["preload window.api"]
    Ipc["ipcMain registry"]
    ElectronAdapters["Electron adapters"]
  end

  subgraph Http["HTTP target"]
    HttpClient["Generated HTTP client"]
    Nest["Nest RPC + chat controllers"]
    Static["Serve renderer out/"]
  end

  subgraph Shared["Shared runtime"]
    Controllers["src/main/controllers"]
    StreamService["ChatStreamingService"]
    Core["packages/core services/repositories"]
    DB["PGlite + migrations"]
  end

  DataSource -->|electron| Preload --> Ipc --> Controllers
  DataSource -->|http| HttpClient --> Nest --> Controllers
  ChatTransport -->|electron| Ipc
  ChatTransport -->|http| Nest
  Ipc --> StreamService
  Nest --> StreamService
  Controllers --> Core --> DB
  StreamService --> Core
  Static --> Renderer
```

## Key responsibilities

### Main and HTTP runtime (`src/main`)

- Electron startup/lifecycle and `BrowserWindow` creation (`src/main/index.ts`).
- HTTP startup through NestJS (`src/main/http/index.ts`).
- Database initialization (`DatabaseManager.initialize(...)`) and migration execution for both targets.
- IPC registration: controllers are registered via `IpcHandlerRegistry` (`src/main/ipc/index.ts`).
- HTTP RPC registration: generated controller manifest drives `POST /api/rpc/:controller/:handler`.
- Chat streaming business flow in `src/main/services/ChatStreamingService.ts`.
- ACP agent process/runtime orchestration in `src/main/services/AcpAgentRuntimeService.ts`.
- Electron streaming delivery that needs `webContents.send` (`StreamingChatController`).
- HTTP streaming delivery through `src/main/http/ChatHttpController.ts`.
- Main logging (`src/main/logger.ts`) and update checks (`update-electron-app`).

### Preload (`src/preload`)

- Defines the renderer-accessible API surface (`window.api`) via `contextBridge`.
- `src/preload/api.ts`, `src/preload/rpc-api.ts`, `src/preload/contracts/*.ts`, `src/preload/api/*.ts`, and `src/preload/http-api/*.ts` are generated from controller decorators using `scripts/generate-api.ts`.
- `src/preload/rpc-api.ts` applies only to the Electron target; `src/preload/api.ts` stays browser-safe for HTTP/static renderer builds.

### Renderer (`src/renderer`)

- Next.js App Router UI.
- Owns a single bounded Zustand store for shared renderer state.
- `src/renderer/src/app/store-provider.tsx` creates the app store once per renderer tree and owns the SWR cache provider used by feature hooks.
- Renderer components should use feature SWR hooks for backend-backed request/response data, feature `use-*-page-state.ts` hooks for orchestration, and focused Zustand slices for renderer-only state.
- Production output is static (`next.config.ts` uses `output: "export"`), written to `src/renderer/out/`.
- Request/response data flows resolve in feature backend modules under `src/renderer/src/features/*/*-api.ts`, all built on `src/renderer/src/lib/store/backend-hooks.ts`, which consume the resolved adapter from `src/renderer/src/lib/store/app-data-source.ts`.
- Direct `window.api` usage should stay isolated to `src/renderer/src/lib/store/app-data-source.ts` and transport modules such as `src/renderer/src/chat-transport.ts`.
- `NEXT_PUBLIC_COSMO_BACKEND=electron|http` selects the runtime adapter at build/dev time.
- HTTP RPC calls use `src/preload/api.ts`.

### Core package (`packages/core`)

- Shared DTOs and types (`packages/core/dto.ts`).
- Provider catalog metadata shared across processes (`packages/core/providerCatalog.ts`).
- The planned provider registry contract, executable-adapter boundary, support
  policy, lifecycle, and migration rules are defined in
  [`docs/specs/provider-registry.md`](specs/provider-registry.md). Its threat
  model is [`docs/specs/provider-registry-threat-model.md`](specs/provider-registry-threat-model.md).
- ACP agent metadata, registry cache, and redacted DTOs for local Agent Client Protocol runtimes.
- Drizzle schema and DB manager (`packages/core/database/*`).
- Repositories and services (`packages/core/repositories/*`, `packages/core/services/*`).
- DI container (`packages/core/inversify.config.ts`) used as the parent container for main.
- Command registry and parsing utilities (`packages/core/commands/*`), including built-ins and user-defined commands stored in the DB.
- Runtime-agnostic platform seams in `packages/core/platform/*`, currently `SecretStore` and `CoreLogger`.

### Command flow (high-level)

1. Renderer triggers a feature mutation hook from the bounded store-backed UI.
2. User submits a command (typed or selected).
3. The feature hook resolves through the shared app data source adapter to preload or HTTP.
4. The active backend resolves the command through `CommandController` -> `CommandService`.
5. The resolved prompt is sent through the normal chat streaming pipeline.

### ACP agent flow (high-level)

1. Renderer loads installed agents and registry metadata through the generated `acpAgent` RPC group.
2. Agent definitions live in `AcpAgent`; registry responses are cached in `AcpRegistryCache`.
3. Secrets in agent environment variables stay encrypted through `SecretStore`; renderer responses only include env key names.
4. Chat sends either model metadata or agent metadata. `ChatStreamingService` branches on `runtime`.
5. Model chats keep the existing provider registry and MCP/web-search tools. Agent chats build an ACP provider in main/HTTP, pass selected MCP servers through the ACP session config, and stream through the same AI SDK UI message path.

## Build pipeline (how packaging works)

### Electron development (`npm run dev` / `npm run dev:electron`)

- Runs Next dev server (`src/renderer`) with `NEXT_PUBLIC_COSMO_BACKEND=electron` and Electron Forge start concurrently.
- Main loads the dev URL: `http://localhost:3000/splash` (see `src/main/index.ts`).

### HTTP development (`npm run dev:http`)

- Runs Nest on `127.0.0.1:4000` and Next dev on `localhost:3000`.
- Renderer uses `NEXT_PUBLIC_COSMO_BACKEND=http` and `NEXT_PUBLIC_COSMO_API_BASE=http://127.0.0.1:4000/api`.
- Nest enables CORS only for the local Next dev origins.

### Electron production (`npm run make` / `npm run package`)

1. Build renderer: `npm run build:renderer:electron`
    - Produces static output under `src/renderer/out/`.
2. Electron Forge packaging (`apps/cosmo-desktop/forge.config.ts`):
    - Root `postinstall` runs `scripts/patch-electron-forge-plugin-vite.mjs` so Forge's preload build stays compatible with the current Vite version.
    - Vite plugin builds main and preload (`apps/cosmo-desktop/vite.main.config.mts`, `apps/cosmo-desktop/vite.preload.config.mts`) into `apps/cosmo-desktop/.vite/`.
    - `NextPlugin` copies `src/renderer/out/` into the packaged renderer directory.
    - `@electric-sql/*` is copied into the package so PGlite works at runtime.

### HTTP production (`npm run build:http` / `npm run start:http`)

1. Generate APIs: preload API, HTTP RPC manifest, and renderer HTTP client.
2. Build renderer: `npm run build:renderer:http`.
3. Vite builds the Nest entry from `apps/cosmo-http/src/index.ts` to `apps/cosmo-http/.vite/http/main.js`.
4. `apps/cosmo-http/vite.config.mts` copies `apps/cosmo-web/out/` to `apps/cosmo-http/.vite/http/public` and `migrations/` to `apps/cosmo-http/.vite/http/migrations`.
5. `npm run start:http` starts the built Nest service.

For the detailed accepted specs, see `docs/specs/dual-runtime/`.
