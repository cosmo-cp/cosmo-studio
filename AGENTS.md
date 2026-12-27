# Cosmo Studio agent guide

Read the [project README](README.md) for product capabilities and setup. Follow this guide and the relevant workspace `AGENTS.md` or `AGENTS.override.md`. When changing architecture, workflows, scripts, or conventions, update this guide and the relevant scoped guide in the same PR.

Before starting a task, search and read the relevant installed Next.js docs under `node_modules/next/dist/docs/`. Start with `01-app/02-guides/static-exports.md` for the renderer's export model. If the docs are missing, run `npx @next/codemod agents-md --output next-docs-index.md` to retrieve them and write the generated index to a separate file.

## Code ownership

Cosmo Studio serves a static Next.js renderer from Electron and a local NestJS HTTP service. `NEXT_PUBLIC_COSMO_BACKEND=electron|http` selects the renderer transport.

| Workspace | Owns |
| --- | --- |
| [Desktop](apps/cosmo-desktop/AGENTS.md) | Electron lifecycle, OS adapters, database startup, IPC registration, preload, and Forge packaging |
| [HTTP](apps/cosmo-http/AGENTS.md) | NestJS startup, static serving, RPC dispatch, HTTP streaming, and enterprise module loading |
| [Web](apps/cosmo-web/AGENTS.md) | Static UI, feature hooks, renderer state, chat transport, and enterprise UI extensions |
| [Backend common](packages/backend-common/AGENTS.md) | Shared RPC controllers, chat streaming, ACP processes and sessions, workspace execution locks, and task and workflow orchestration |
| [Contracts](packages/contracts/AGENTS.md) | Browser-safe API types and HTTP clients, plus desktop-only capability contracts |
| [Core](packages/core/AGENTS.md) | Domain logic, DTOs, providers, ACP definitions and registry, workspace data, MCP OAuth, Drizzle/PGlite, and platform interfaces |
| [Guardrails](packages/guardrails/AGENTS.md) | Prompt injection and leakage detection, PII redaction, and secret scanning |
| [Scripts](scripts/AGENTS.override.md) | API generation and repository tooling |

Follow the [shared package guide](packages/AGENTS.override.md) under `packages/`. Keep runtime-specific adapters in their apps and inject platform interfaces into shared services. Core, contracts, and runtime-agnostic backend-common code must stay independent of Electron, `safeStorage`, and desktop logging.

## Renderer and runtime boundaries

- Put reusable UI in `apps/cosmo-web/src/components/` and feature orchestration in `src/features/*/use-*-page-state.ts`. Keep pages presentational. Use feature-owned SWR hooks built on `useBackendQuery()` and `useBackendMutation()` for backend data. Keep renderer-only state in focused slices of the bounded Zustand store. `StoreProvider` owns both the store and SWR cache.
- Keep direct backend calls in `app-data-source.ts` and `chat-transport.ts`. Use the feedback store and host for toasts. Keep Node and Electron APIs out of renderer code.
- Keep `contextIsolation: true` and `nodeIntegration: false`. Expose narrow capabilities through preload's typed `window.api`. Keep raw `ipcRenderer`, `fs`, and arbitrary Node APIs inside the runtime. Use window-scoped IPC for desktop file access and the capability definitions in `packages/contracts/desktop-api.ts`.
- Treat IPC and HTTP RPC inputs as untrusted. Validate at the boundary with Zod and reject unknown fields. Preserve HTTP's local single-user default with `COSMO_HTTP_HOST=127.0.0.1` unless an accepted auth or deployment spec changes it.
- Keep shared streaming in `ChatStreamingService`, Electron delivery in `StreamingChatController`, and HTTP delivery in `ChatHttpController`. Use `WorkspaceExecutionLockService` for chat and task leases with parent and child path overlap checks. Preserve ACP turn Git baselines and stream and persist per-turn file summaries with the assistant response. Save the selected workspace path with each turn so historical file links can be checked against it.
- Keep MCP OAuth loopback handling and grant storage in `McpOAuthService` across both runtimes. Keep grants separate from renderer-facing configuration. Return redacted ACP agent views and keep environment values in the backend.

Power Mode runs outside the app shell in Electron and the local HTTP renderer and uses Dockview for panel layout. Reuse the standard conversation surface and app-level chat session registry. Use the renderer’s SWR backend hooks and the shared RPC API to persist layouts in each runtime’s local database. Layouts can contain chats linked to any folder.

## API and database changes

Use the same UUID for a user message in the renderer and database. A retry must preserve the saved user message and its workspace snapshot.

Keep image previews on the same bounded desktop reader as text. Use the preview's workspace context for the full-screen file tree and live Git changes.

1. Place shared DTOs in `packages/core/dto.ts` or `packages/core/types/`. Define shared request/response handlers in `packages/backend-common/controllers/` with `@IpcHandler` and a Zod argument tuple. Use `@IpcOn` for Electron-only fire-and-forget events.
2. Register new controllers in `scripts/generate-api.ts` and bind them as `TYPES.Controller` in the desktop container. The HTTP runtime consumes the generated manifest.
3. Run `pnpm run generate-api` and review the generated contracts, HTTP clients, preload clients and barrel, and HTTP manifest. Edit the controller or generator to change generated output. Cover new API behavior with unit and integration tests, including boundary validation.

For schema changes, run `pnpm --filter core run db:generate` and `pnpm --filter core run db:check`. Commit the migrations under `packages/core/migrations/`. Keep nullable ownership columns (`organizationId`, `userId`) out of client input DTOs. Electron and HTTP use separate default data directories.

## UI conventions

- Use the existing shadcn/Radix primitives, Tailwind v4 semantic tokens, `next-themes`, and `lucide-react` icons. Follow the sidebar, content header, and card patterns. Use semantic theme colors and safe Markdown rendering. Sanitize content before any use of `dangerouslySetInnerHTML`.
- Check narrow layouts, light and dark contrast, keyboard access, and visible focus. Give icon-only controls accessible names and tooltips. Pair color with text or icons. Keep overflowing content scrollable within its intended container.

Keep review screenshots outside the repository.

## Development and verification

Cosmo Studio supports Windows, macOS, and Linux. Write application code, scripts, and tests to work on all three. Use platform-aware filesystem paths and process APIs. Account for OS differences such as line endings, executable resolution, and file locking when they affect behavior or assertions.

Enable Corepack and run `pnpm install` at the root. Keep runtime dependencies in the importing workspace, root-only tooling in the root manifest, and internal dependencies on `workspace:*`. Use `pnpm run dev` or `pnpm run dev:electron` for desktop and `pnpm run dev:http` for the HTTP service and renderer. See the workspace READMEs for `.env` setup and standalone commands.

For code changes, run:

1. `pnpm exec biome format --write <changed files>` from the owning workspace or `scripts/`, then `pnpm run format:check`, `pnpm run lint`, and `pnpm run typecheck` from the root.
2. Targeted tests first, then `pnpm run test` and `pnpm run test:coverage`. Target full meaningful line and branch coverage for changed code, including failure paths, validation, and persistence behavior. Use platform-aware paths and assertions on macOS, Windows, and Linux. Add a missing harness or report the blocker. Cover critical user flows with Playwright in Electron mode.
3. `pnpm run build:http` and `pnpm run package`, sequentially because they share the renderer `out/` directory. `./pre-pr-checks.sh [--skip-install]` runs local CI checks, including unsigned package and make builds.

Declare build-affecting environment variables and cross-workspace inputs in `turbo.json`, including renderer `.env*` files. Keep Electron package, make, and publishing uncached, and keep credentials out of caches. Run `npm audit` regularly at the root and in `apps/cosmo-web`.

## Maintainability and docs

- Reuse existing logic and contracts, keep functions focused, and add a short comment before each method explaining why it exists.
- Use the desktop and renderer `electron-log` scopes and `getCoreLogger()` in shared code. Log startup, DB migrations, IPC boundaries, and stream start, end, and errors with stable IDs such as `chatId` or `providerId`. Keep secrets and sensitive prompts out of logs.
- Update affected workspace READMEs when architecture, flows, boundaries, or setup change. Record cross-workspace decisions in the affected READMEs and keep the root README current for setup and releases. Prefer official dependency documentation when changing behavior.

Keep chat task proposals subject to the Tasks flag and persona permissions. Only a reviewed submission may save a task. Preserve the draft request UUID across retries and keep execution separate.

Keep chat task management scoped to the registered chat workspace. Tools can propose changes. Only an explicit confirmation may consume the server-held review ID. Preserve atomic version checks and keep execution separate.

Keep plan creation atomic and start execution only on a separate explicit action.

Studio has one local user per database. Keep its inbox independent of authentication and tenant identity. Keep notification events tied to backend decisions and settled attempts. Use the generated inbox API for both transports. Keep external copy generic and navigation separate from execution.

Keep List, Kanban and Calendar on the same task filters and detail actions. Route Kanban drops through the manual status override, independently of execution.

Keep notification settings window-scoped and argument-free. Only Electron selects the native panel. Preserve manual browser and desktop instructions.

Keep live task text scoped to an open viewer and a single execution. Exclude reasoning and tool payloads. Closing a viewer must leave execution unchanged.

Preserve the required PR job name and the conservative [Markdown CI policy](specs/markdown-ci.md). Test changes with `python3 -B .github/ci/test_markdown.py`.
Keep Turbo snapshots writable by main builds only. Preserve native tests on all platforms.
