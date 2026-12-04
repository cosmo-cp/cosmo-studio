# `Cosmo Studio` — AGENTS Guide (single source of truth)

This file is written for AI agents/LLMs and engineers working in this repo. It explains **how the project is structured**, **where code belongs**, **how to ship safely**, and **what quality bars are non‑negotiable**.

If you change architecture, workflows, scripts, or conventions, update this file and the relevant workspace `AGENTS.md` or `AGENTS.override.md` in the same PR.

For a quick product-capability overview before planning or answering feature questions, read the [project README](README.md).

## Project map (read this first)

Cosmo Studio is a dual-runtime app with a static-exported Next.js UI. It builds as an Electron desktop app and as a local NestJS HTTP service.

- **Electron desktop app** ([agent guide](apps/cosmo-desktop/AGENTS.md))
    - Entry point `apps/cosmo-desktop/src/index.ts`, Forge config `apps/cosmo-desktop/forge.config.ts`.
    - Self-contained Electron + Forge workspace (`forge.config.ts`, `forge.env.d.ts`, `entitlements.plist`, `vite.main.config.mts`, `vite.preload.config.mts`, `icons/`).
    - Owns windows, app lifecycle, desktop database initialization, IPC registration (`IpcHandlerRegistry`).
- **HTTP service runtime** ([agent guide](apps/cosmo-http/AGENTS.md))
    - Entry point `apps/cosmo-http/src/index.ts`.
    - Owns Nest bootstrap, static renderer serving, generated RPC dispatch, HTTP chat streaming, and enterprise module loading (`@ee/enterprise-modules` -> `apps/cosmo-http/src/ee-stub/` or private `apps/cosmo-http/src/ee/`).
- **Preload (security boundary)**: `apps/cosmo-desktop/preload/` (entry: `apps/cosmo-desktop/preload/index.ts`)
    - Exposes a minimal, typed `window.api` via `contextBridge`.
    - The IPC clients in `apps/cosmo-desktop/preload/api/` and their `rpc-api.ts` barrel are generated (see “IPC & API generation”).
- **Shared contracts package** ([agent guide](packages/contracts/AGENTS.md))
    - Browser-safe API barrel (`packages/contracts/api.ts`), generated DTO interfaces (`packages/contracts/contracts/*`), and HTTP fetch clients (`packages/contracts/http-api/*`).
- **Shared backend runtime package** ([agent guide](packages/backend-common/AGENTS.md))
    - Shared IPC/HTTP controllers (`packages/backend-common/controllers/*`), decorators (`packages/backend-common/ipc/Decorators.ts`), feature flags, and runtime services (`ChatStreamingService`, `AcpAgentRuntimeService`, `WorkspaceExecutionLockService`, `WorkflowExecutionService`, `TaskExecutionService`, etc.) shared between Electron and HTTP runtimes.
- **Renderer (Next.js UI)** ([agent guide](apps/cosmo-web/AGENTS.md))
    - Runs in the BrowserWindow or browser, talks to the active backend through a bounded Zustand store, feature SWR hooks, and chat transport adapters.
    - Next config is `output: "export"` (static build to `apps/cosmo-web/out/`).
    - Uses a single bounded Zustand store created in `apps/cosmo-web/src/lib/store/store.ts` and mounted in `apps/cosmo-web/src/app/store-provider.tsx`; `StoreProvider` also owns the renderer SWR cache.
    - Request/response flows go through feature-owned SWR hooks under `apps/cosmo-web/src/features/*/*-api.ts`, all built on `apps/cosmo-web/src/lib/store/backend-hooks.ts`, while renderer-only state stays in focused slices.
    - Feature orchestration belongs in `apps/cosmo-web/src/features/*/use-*-page-state.ts`; keep page/components presentational where possible.
    - Reusable renderer UI components belong in `apps/cosmo-web/src/components/`; do not place shared components under `apps/cosmo-web/src/features/`.
    - Backend resolution lives in `apps/cosmo-web/src/lib/store/app-data-source.ts`; user-facing toasts are queued in `apps/cosmo-web/src/lib/store/ui-feedback-store.ts` and rendered by `apps/cosmo-web/src/components/ui-feedback-host.tsx`.
    - Enterprise UI extension seams live in `apps/cosmo-web/src/lib/extensions.ts` (wired via `@ee/*` to `apps/cosmo-web/src/ee-stub/` or private `ee/`).
    - `NEXT_PUBLIC_COSMO_BACKEND=electron|http` selects `window.api` versus the browser-safe `httpApi` exported from `contracts/api`.
- **Core package (domain + DB + AI)** ([agent guide](packages/core/AGENTS.md))
    - Drizzle schema, repositories/services, DTOs, and Platform SPIs (`packages/core/platform/*`: `ComputeRuntimeDriver`, `LicenseService`, `TelemetryEmitter`, `AuthContext`) shared across processes.
    - Imported as `core/...` from main/HTTP/renderer/preload/backend-common.
    - Platform concerns use injected interfaces such as `SecretStore` and `CoreLogger`.
- **Guardrails package** ([agent guide](packages/guardrails/AGENTS.md))
    - Prompt injection, prompt leakage, PII redaction, and secret scanning engine.
- **ACP agents**: `packages/core/services/AcpAgentService.ts`, `packages/core/services/AcpRegistryService.ts`, `packages/backend-common/services/AcpAgentRuntimeService.ts`
    - Agent definitions and registry cache are shared domain data; process spawning and ACP provider sessions stay in main/HTTP runtime.
    - Renderer receives redacted agent views only; env values are never returned.
- **Task scheduling**: One-time starts are persisted by Core and dispatched by the shared task execution service in both runtimes. See [the scheduling design](docs/task-scheduling.md).
- **Workspaces & Execution Concurrency**: `packages/core/services/WorkspaceService.ts`, `packages/backend-common/services/WorkspaceExecutionLockService.ts`
    - Workspaces decouple coding agents from hardcoded paths; selectable across Chat and Tasks.
    - `WorkspaceExecutionLockService` enforces mutual exclusion across interactive chat turns and background tasks using hierarchical path overlap checking (`isPathOverlapping`).
    - Platform folder picking uses the injected `FolderPickerService` interface (`ElectronFolderPickerService` on desktop, `HttpFolderPickerService` in HTTP mode).
- **Tooling/scripts**: `scripts/`
    - `scripts/generate-api.ts` generates the shared contracts and HTTP clients, Electron preload clients and barrel, and HTTP RPC manifest from `packages/backend-common/controllers/*`.
    - `apps/cosmo-web/scripts/download-provider-logos.ts` maintains the renderer's provider logo assets.
- **Database**: Drizzle ORM + PGlite
    - Schema: `packages/core/database/schema/` (core tables include nullable `organizationId`/`userId` columns omitted from client input DTOs)
    - Core migrations output: `packages/core/migrations/`
    - Drizzle config: `packages/core/drizzle.config.ts`
    - Electron and HTTP use separate default data directories.

Each workspace has a `README.md` covering its role and architecture. Its `AGENTS.md` covers code placement, boundaries, and verification.

## 1) Feature planning & code placement (strict)

Before coding, decide **where the feature belongs**. Default to keeping the renderer “dumb” and moving I/O + business logic out of it.

### Decision tree

1. **Pure UI/UX change (layout, styling, components, interaction)**  
   → `apps/cosmo-web/src/...`
   → Reusable renderer components must live in `apps/cosmo-web/src/components/`.
   → Keep feature-specific orchestration, hooks, and state in `apps/cosmo-web/src/features/*`.

2. **Needs OS access / Electron APIs / desktop app lifecycle**
   → `apps/cosmo-desktop/src/...`
   If the renderer needs it, expose a minimal IPC API via preload (see below).

3. **Needs HTTP service behavior / Nest endpoint / static serving**
   → `apps/cosmo-http/src/...`
   Keep reusable business logic in `packages/backend-common` or `packages/core` when Electron also needs it.

4. **Database work (schema/repository/service) or cross-process domain logic**
   → `packages/core/...`
    - Schema changes → also create migrations (`pnpm --filter core run db:generate`) under `packages/core/migrations/` and validate (`pnpm --filter core run db:check`).

5. **AI/model provider logic** (providers, streaming, prompt assembly, tool calls)
   → Prefer `packages/core/...` for provider registry + model selection logic.
   → Keep shared chat streaming in `packages/backend-common/services/ChatStreamingService.ts`.
   → Keep Electron delivery in `StreamingChatController`; keep HTTP delivery in `ChatHttpController`.
   → ACP agent persistence/registry logic belongs in `packages/core`; ACP subprocess/session creation belongs in `packages/backend-common/services/AcpAgentRuntimeService.ts`.

6. **Shared types/DTOs**
   → `packages/core/dto.ts` (and types under `packages/core/types/`)

7. **Anything crossing the process boundary** (renderer ⇄ main/backend)
   → Add `@IpcHandler` in `packages/backend-common/controllers/*` with a zod tuple schema, then regenerate APIs.
   → Renderer components should use feature hooks/page-state hooks backed by `useBackendQuery()`, `useBackendMutation()`, or `createChatTransport()`.

### Non‑negotiables

- Renderer **must not** import Node/Electron APIs directly.
- Preload is a security boundary: expose **capabilities**, not modules.
- All IPC and HTTP RPC input is untrusted: validate/sanitize with `zod` at the boundary.
- `packages/core`, `packages/contracts`, and `packages/backend-common` (runtime-agnostic parts) must not import Electron, `safeStorage`, or `apps/cosmo-desktop/src/logger`.

## 2) IPC & API generation (how `window.api` works)

We use a declarative IPC pattern:

- Decorators live in `packages/backend-common/ipc/Decorators.ts`
    - `@IpcController("prefix")` on controller classes
    - `@IpcHandler("method", z.tuple([...]))` for request/response APIs shared by Electron IPC and HTTP RPC
    - `@IpcOn("event", z.tuple([...]))` for Electron-only fire-and-forget events (used for streaming)
- Controllers live in `packages/backend-common/controllers/*` and are bound in `apps/cosmo-desktop/src/inversify.config.ts`; HTTP imports reusable controller constructors through the generated manifest (`apps/cosmo-http/src/rpc-manifest.ts`).
- IPC registration happens in `apps/cosmo-desktop/src/ipc/index.ts` via `IpcHandlerRegistry`.

### Adding a new IPC API (checklist)

1. Add method to an existing controller (or create a new controller):
    - File: `packages/backend-common/controllers/<Something>Controller.ts`
    - Add `@IpcHandler("...")` (for invoke) or `@IpcOn("...")` (for send).
2. Add a `z.tuple([...])` schema to the decorator and keep any deeper domain validation in the controller/service.
3. Bind every new controller in `apps/cosmo-desktop/src/inversify.config.ts` with the same ServiceIdentifier type `TYPES.Controller`.
4. Run `pnpm run generate-api` from the root to refresh the shared contracts, preload clients, and HTTP RPC manifest.
5. Ensure renderer components use the shared Zustand store plus feature backend/page-state hooks for request-response flows, and keep any direct transport calls isolated to `apps/cosmo-web/src/lib/store/app-data-source.ts` and `apps/cosmo-web/src/chat-transport.ts`.
6. Add tests (unit + integration) for the new behavior.

### Generated files policy

- `scripts/generate-api.ts` produces `packages/contracts/api.ts`, `packages/contracts/{contracts,http-api}/*.ts`, `apps/cosmo-desktop/preload/api/*.ts`, `apps/cosmo-desktop/preload/rpc-api.ts`, and `apps/cosmo-http/src/rpc-manifest.ts`. Change the controller or generator and regenerate these files.
- If the generator can’t express a new shape, update the generator and regenerate.

## 3) Frontend design guidelines (intuitive, accessible, mobile‑first)

The current UI (see screenshots in the PR description / repository) establishes:

- A **left app sidebar** (Cosmo logo + primary nav + Settings).
- A **content header** with utility actions (e.g., “Give us a Star on GitHub”, theme toggle).
- Card-based panels, neutral palette, rounded corners, soft borders.

### Design system and branding

- Use the existing Shadcn/Radix component primitives in `apps/cosmo-web/src/components/ui/`.
- Styling is Tailwind v4 + CSS variables in `apps/cosmo-web/src/app/globals.css` (neutral base, light/dark).
- Prefer consistent spacing/radius:
    - Outer containers use `rounded-lg`, `border`, `bg-background`.
    - Content widths: follow existing patterns like `max-w-3xl mx-auto` for inputs.
- Icons: `lucide-react` only.
- Theme: use `next-themes` and do not hardcode colors; use semantic tokens (e.g., `bg-background`, `text-foreground`, `border-border`).

### Accessibility (must)

- All interactive controls must be keyboard-accessible and have visible focus.
- Provide `aria-label` / `sr-only` text where the UI is icon-only.
- Add tooltip where the UI is icon-only.
- Maintain sufficient contrast in both themes; do not rely on color alone to convey state.
- Avoid `dangerouslySetInnerHTML` unless content is sanitized.

### Mobile-first and responsive

- Start from small screens: ensure the sidebar collapses/works, and main content does not overflow.
- Avoid fixed heights unless paired with `min-h-0`/`overflow-hidden` (see existing layout usage).
- Prefer container queries and responsive utilities already in use.

For renderer-specific implementation conventions, see the [Cosmo Web agent guide](apps/cosmo-web/AGENTS.md).

## 4) Development workflow (commands + expectations)

### Installation

- Root is a pnpm workspace managed with Turborepo (`turbo.json`): installs root + `apps/*` + `packages/*`.
- Enable Corepack and run `pnpm install` at the repo root. The workspace uses a hoisted node linker for the existing shared tooling and Electron packaging; internal packages use `workspace:*`. Declare runtime dependencies in each workspace that imports them, and keep root-only tooling in the root manifest.

### Day-to-day commands (root)

- Copy `apps/cosmo-desktop/.env.example` to `apps/cosmo-desktop/.env` for desktop development. HTTP configuration is optional and documented in `apps/cosmo-http/.env.example`; workspace commands load each runtime’s own `.env`.
- `pnpm run dev` / `pnpm run dev:electron` (or `pnpm exec turbo run dev` / `pnpm exec turbo run dev:electron`) — Run Next dev server + Electron in development via Turborepo.
- `pnpm run dev:http` (or `pnpm exec turbo run dev:http`) — Run Nest HTTP service on `4000` + Next dev on `3000` via Turborepo.
- `pnpm run generate-api` — Regenerate contracts (`packages/contracts`), preload barrel (`apps/cosmo-desktop/preload/rpc-api.ts`), and HTTP RPC manifest (`apps/cosmo-http/src/rpc-manifest.ts`) from controllers.
- `pnpm run build:http` — Generate APIs, build HTTP renderer, build Nest entry, copy renderer output and migrations.
- `pnpm run typecheck` — Run cacheable workspace TypeScript checks in parallel with Turborepo; the contracts configuration also checks repository scripts and the web task checks both renderer and Node configurations. Keep cross-workspace inputs in `turbo.json` current. HTTP development and script execution use workspace-owned Node configurations.
- `pnpm run lint` — Run Biome lint across all workspaces and root scripts via Turborepo.
- `pnpm run format` / `pnpm run format:check` / `pnpm run fix` — Format, check formatting, or apply Biome safe fixes repository-wide; PR and main CI run the formatting check. Each app and package has its own `biome.json`; repository scripts use `scripts/biome.json`. Biome covers JavaScript and TypeScript files, excluding downloaded UI primitives; API generation applies Biome to generated code. Biome checks unresolved imports, with documented exceptions for the HTTP enterprise alias and React Fragment; it does not reproduce every former ESLint or Next.js rule and does not sort imports automatically.
- `pnpm run test` / `pnpm run test:coverage` — Run Vitest suites across all workspaces via Turborepo. Use each workspace’s `test:watch` script for watch mode.
- `pnpm run package` / `pnpm run make` / `pnpm run publish` — Build Electron renderer then package/make/publish via Electron Forge.
- `./pre-pr-checks.sh [--skip-install]` — Run local equivalents of the PR and main CI checks on the current platform, including unsigned package and make builds. By default it installs from the frozen pnpm lockfile.
- PR and main CI persist `.turbo/cache` by OS, architecture, and Node version. Declare build-affecting environment variables and non-workspace inputs in `turbo.json`; renderer `.env*` files are build inputs. Keep Electron package/make and publishing uncached, and never cache credentials.

### Workspace commands from the repository root

- `pnpm --filter cosmo-web run dev` starts the Next.js development server.
- `pnpm --filter cosmo-desktop run start` starts Electron against a running Next.js development server. Set `DATABASE_NAME` for the development database.
- `pnpm --filter cosmo-http run dev:http` starts the development API. `pnpm --filter cosmo-http run start` starts the built HTTP service.
- `pnpm --filter cosmo-web run build:electron` and `pnpm --filter cosmo-web run build:http` build the corresponding static renderer exports with Webpack. Run these sequentially because they share the same `out/` directory.
- `pnpm --filter core run db:generate` generates migrations in `packages/core/migrations/`. Use the same filter with `db:check`, `db:migrate`, `db:studio`, `db:push`, `db:pull`, or `db:up` for other Drizzle commands.
- `pnpm --filter cosmo-web run download-provider-logos` refreshes the provider logo assets from models.dev.

### Renderer commands (`apps/cosmo-web`)

- `pnpm run dev` / `pnpm run dev:electron` — Next dev (Turbopack) configured for Electron (`NEXT_PUBLIC_COSMO_BACKEND=electron`).
- `pnpm run dev:http` — Next dev (Turbopack) configured for local HTTP runtime (`NEXT_PUBLIC_COSMO_BACKEND=http`).
- `pnpm run build` — Static export build (`output: "export"`) to `apps/cosmo-web/out/`.
- `pnpm run lint` — Biome lint for UI code.
- `pnpm run test` / `pnpm run test:watch` — Run renderer component tests (Vitest + React Testing Library) via `apps/cosmo-web/vitest.config.mts`.

### CI mindset (even locally)

When you change code, always run:

1. Lints and types: `pnpm run lint` and `pnpm run typecheck`
2. Formatting: run `pnpm exec biome format --write <changed files>` from the owning workspace (or `scripts/`) after every code change
3. Tests: add/run targeted tests first, then full suite (`pnpm run test`) and coverage (`pnpm run test:coverage`)
4. Build check: HTTP build (`pnpm run build:http`) and Electron package (`pnpm run package`)

## 5) Testing policy (strict, 100%+ mindset)

We target **100%+ meaningful coverage** (branch + line) for new/changed code. “Every line has a test” means:

- Every behavior branch has an assertion.
- No untested error handling.
- No untested IPC validation.
- No untested DB queries/repository behaviors.

### What to test

- Write tests with macOS, Windows, and Linux in mind. Use platform-aware paths and account for filesystem differences such as executable permissions; preserve meaningful assertions on each platform.
- `packages/core`: pure unit tests for services/repositories (mock DB boundary or use ephemeral PGlite).
- `packages/backend-common`: controller validation/streaming and shared service tests.
- `packages/contracts`: contract generation & type alignment tests.
- `apps/cosmo-desktop/src`: integration tests for IPC registration and Electron runtime adapters (mock Electron pieces where needed).
- `apps/cosmo-desktop/preload`: unit tests verifying the exposed API shape and argument validation.
- `apps/cosmo-http`: HTTP bootstrap/RPC/streaming runtime tests.
- `apps/cosmo-web`: component tests for UI logic; behavior tests for flows.
- **Automation/E2E**: use Playwright (Electron mode) to cover full user flows (chat, provider management, settings).

If a test harness is missing for an area, create it as part of the change. If you can’t, stop and explain the blocker.

## 6) Security & vulnerability review (must)

- IPC and HTTP RPC are untrusted input: validate with `zod` and reject unknown fields.
- Never expose `fs`, `ipcRenderer`, or arbitrary Node APIs to the renderer.
- Keep `contextIsolation: true`, `nodeIntegration: false`.
- Never log secrets (API keys, tokens, full prompt content if it contains sensitive data).
- HTTP v1 is local single-user only; keep `COSMO_HTTP_HOST` defaulted to `127.0.0.1` unless an accepted auth/deployment spec says otherwise.
- Run dependency audits regularly:
    - `npm audit` at repo root
    - `npm audit` in `apps/cosmo-web`

## 7) Documentation policy

Documentation is part of the feature, not an afterthought.

- **Code-level docs**: add short comments _before each method_ explaining **why** it exists (not what the code literally does).
- Keep workspace READMEs current when architecture, flows, boundaries, or local run instructions change. Record cross-workspace architectural decisions in `docs/` and keep the project README current for getting started and releases.
- Update the relevant `AGENTS.md` or scoped override when development conventions change.

## 8) Maintainability & logging (make bugs easy to find)

Follow these rules:

- Use meaningful names, consistent formatting, and keep functions small.
- Minimize nesting; use early returns.
- Prefer SRP (single responsibility), loose coupling, high cohesion.
- Reuse existing code, generated contracts, and shared helpers whenever possible; do not duplicate logic or type definitions unless a process/runtime boundary truly requires a separate implementation.
- Avoid globals; remove dead code.

Logging:

- Use `electron-log` scopes:
    - Electron main: `apps/cosmo-desktop/src/logger.ts` (`logger = log.scope("main")`)
    - renderer: `apps/cosmo-web/src/logger.ts` (`logger = log.scope("renderer")`)
- Core and shared backend code use `CoreLogger` (`getCoreLogger()`); bind runtime-specific implementations at startup instead of importing runtime loggers from `packages/core` or `packages/backend-common`.
- Log at critical steps (startup, DB init/migrations, IPC entry/exit, AI stream start/end/error).
- Include stable identifiers (chatId, providerId) but never include secrets.

## 9) Dependency reference (official docs)

Prefer official docs when changing behavior:

### App/runtime

- Electron: https://www.electronjs.org/docs/latest
- Electron Forge: https://www.electronforge.io/
- Vite: https://vite.dev/
- Next.js: https://nextjs.org/docs
- React: https://react.dev/

### AI stack

- Vercel AI SDK (`ai`, `@ai-sdk/*`): https://sdk.vercel.ai/docs
- Anthropic provider: https://sdk.vercel.ai/providers/anthropic
- OpenAI provider: https://sdk.vercel.ai/providers/openai
- Google provider: https://sdk.vercel.ai/providers/google
- Ollama provider (community): https://www.npmjs.com/package/ai-sdk-ollama
- models.dev registry: https://models.dev/

### Data layer

- Drizzle ORM: https://orm.drizzle.team/
- Drizzle Kit: https://orm.drizzle.team/kit-docs/overview
- PGlite: https://pglite.dev/
- Zod: https://zod.dev/

### UI

- Tailwind CSS v4: https://tailwindcss.com/docs
- Radix UI: https://www.radix-ui.com/primitives/docs/overview/introduction
- shadcn/ui: https://ui.shadcn.com/
- lucide-react: https://lucide.dev/

<!-- NEXT-AGENTS-MD-START -->[Next.js Docs Index]|root: ./node_modules/next/dist/docs|STOP. What you remember about Next.js is WRONG for this project. Always search docs and read before any task.|If docs missing, run this command first: npx @next/codemod agents-md --output AGENTS.md|01-app:{04-glossary.md}|01-app/01-getting-started:{01-installation.md,02-project-structure.md,03-layouts-and-pages.md,04-linking-and-navigating.md,05-server-and-client-components.md,06-fetching-data.md,07-mutating-data.md,08-caching.md,09-revalidating.md,10-error-handling.md,11-css.md,12-images.md,13-fonts.md,14-metadata-and-og-images.md,15-route-handlers.md,16-proxy.md,17-deploying.md,18-upgrading.md}|01-app/02-guides:{adopting-partial-prefetching.md,ai-agents.md,analytics.md,authentication-with-cache-components.md,authentication.md,backend-for-frontend.md,building.md,caching-without-cache-components.md,cdn-caching.md,ci-build-caching.md,content-security-policy.md,css-in-js.md,custom-server.md,data-security.md,debugging.md,deploying-to-platforms.md,draft-mode.md,environment-variables.md,forms.md,how-revalidation-works.md,incremental-static-regeneration-cache-components.md,incremental-static-regeneration.md,instant-navigation.md,instrumentation.md,interactive-apps.md,internationalization.md,json-ld.md,keeping-pages-static.md,lazy-loading.md,local-development.md,mcp.md,mdx.md,memory-usage.md,migrating-to-cache-components.md,multi-tenant.md,multi-zones.md,offline-support.md,open-telemetry.md,optimizing-prefetching.md,optimizing-the-static-shell.md,package-bundling.md,ppr-platform-guide.md,prefetching.md,preserving-ui-state.md,preventing-flash-before-hydration.md,production-checklist.md,progressive-web-apps.md,public-static-pages.md,redirecting.md,rendering-philosophy.md,sass.md,scripts.md,self-hosting.md,server-actions.md,server-and-client-boundary.md,single-page-applications.md,static-exports.md,streaming.md,tailwind-v3-css.md,third-party-libraries.md,videos.md,view-transitions.md}|01-app/02-guides/client-side-data-fetching:{swr.md,tanstack-query.md}|01-app/02-guides/migrating:{app-router-migration.md,from-create-react-app.md,from-vite.md}|01-app/02-guides/testing:{cypress.md,jest.md,playwright.md,vitest.md}|01-app/02-guides/upgrading:{agent-upgrade.md,codemods.md,version-14.md,version-15.md,version-16.md}|01-app/03-api-reference:{07-edge.md,08-turbopack.md}|01-app/03-api-reference/01-directives:{use-cache-private.md,use-cache-remote.md,use-cache.md,use-client.md,use-server.md}|01-app/03-api-reference/02-components:{font.md,form.md,image.md,link.md,script.md}|01-app/03-api-reference/03-file-conventions/01-metadata:{app-icons.md,manifest.md,opengraph-image.md,robots.md,sitemap.md}|01-app/03-api-reference/03-file-conventions/02-route-segment-config:{dynamicParams.md,ensureStatic.md,instant.md,maxDuration.md,preferredRegion.md,prefetch.md,runtime.md}|01-app/03-api-reference/03-file-conventions:{default.md,dynamic-routes.md,error.md,forbidden.md,instrumentation-client.md,instrumentation.md,intercepting-routes.md,layout.md,loading.md,mdx-components.md,middleware.md,not-found.md,page.md,parallel-routes.md,proxy.md,public-folder.md,route-groups.md,route.md,src-folder.md,template.md,unauthorized.md}|01-app/03-api-reference/04-functions:{after.md,cacheLife.md,cacheTag.md,catchError.md,connection.md,cookies.md,draft-mode.md,fetch.md,forbidden.md,generate-image-metadata.md,generate-metadata.md,generate-sitemaps.md,generate-static-params.md,generate-viewport.md,headers.md,image-response.md,io.md,navigation.md,next-request.md,next-response.md,next-root-params.md,not-found.md,permanentRedirect.md,prefetch.md,redirect.md,refresh.md,revalidatePath.md,revalidateTag.md,unauthorized.md,unstable_cache.md,unstable_noStore.md,unstable_rethrow.md,updateTag.md,use-link-status.md,use-offline.md,use-params.md,use-pathname.md,use-report-web-vitals.md,use-router.md,use-search-params.md,use-selected-layout-segment.md,use-selected-layout-segments.md,userAgent.md}|01-app/03-api-reference/05-config/01-next-config-js:{adapterPath.md,agentFeedback.md,agentRules.md,agentUpgrade.md,allowedDevOrigins.md,appDir.md,assetPrefix.md,authInterrupts.md,basePath.md,cacheComponents.md,cacheHandlers.md,cacheLife.md,cacheMaxMemorySize.md,compress.md,crossOrigin.md,cssChunking.md,deploymentId.md,devIndicators.md,distDir.md,enablePrerenderSourceMaps.md,env.md,expireTime.md,exportPathMap.md,exposeTestingApiInProductionBuild.md,generateBuildId.md,generateEtags.md,headers.md,htmlLimitedBots.md,httpAgentOptions.md,images.md,incrementalCacheHandlerPath.md,inlineCss.md,instrumentationClientInject.md,logging.md,mdxRs.md,onDemandEntries.md,optimizePackageImports.md,output.md,outputHashSalt.md,pageExtensions.md,partialPrefetching.md,poweredByHeader.md,prefetchInlining.md,productionBrowserSourceMaps.md,proxyClientMaxBodySize.md,reactCompiler.md,reactMaxHeadersLength.md,reactStrictMode.md,redirects.md,rewrites.md,sassOptions.md,serverActions.md,serverComponentsHmrCache.md,serverExternalPackages.md,skipProxyUrlNormalize.md,skipTrailingSlashRedirect.md,staleTimes.md,staticGeneration.md,supportsImmutableAssets.md,taint.md,trailingSlash.md,transpilePackages.md,turbopack.md,turbopackChunking.md,turbopackFileSystemCache.md,turbopackGc.md,turbopackIgnoreIssue.md,turbopackLazyDynamicImports.md,turbopackLazyDynamicImportsSSR.md,turbopackLocalPostcssConfig.md,turbopackMemoryEviction.md,turbopackPluginRuntimeStrategy.md,turbopackRustReactCompiler.md,typedRoutes.md,typescript.md,urlImports.md,useLightningcss.md,useOffline.md,useTypeScriptCli.md,webVitalsAttribution.md,webpack.md}|01-app/03-api-reference/05-config:{02-typescript.md,03-eslint.md}|01-app/03-api-reference/06-cli:{create-next-app.md,next.md}|01-app/03-api-reference/07-adapters:{01-configuration.md,02-creating-an-adapter.md,03-api-reference.md,04-testing-adapters.md,05-routing-with-next-routing.md,06-implementing-ppr-in-an-adapter.md,07-runtime-integration.md,08-invoking-entrypoints.md,09-output-types.md,10-routing-information.md,11-use-cases.md,12-immutable-static-assets.md}|02-pages/01-getting-started:{01-installation.md,02-project-structure.md,04-images.md,05-fonts.md,06-css.md,11-deploying.md}|02-pages/02-guides:{analytics.md,authentication.md,babel.md,ci-build-caching.md,content-security-policy.md,css-in-js.md,custom-server.md,debugging.md,draft-mode.md,environment-variables.md,forms.md,incremental-static-regeneration.md,instrumentation.md,internationalization.md,lazy-loading.md,mdx.md,multi-zones.md,open-telemetry.md,package-bundling.md,post-css.md,preview-mode.md,production-checklist.md,redirecting.md,sass.md,scripts.md,self-hosting.md,static-exports.md,tailwind-v3-css.md,third-party-libraries.md}|02-pages/02-guides/migrating:{app-router-migration.md,from-create-react-app.md,from-vite.md}|02-pages/02-guides/testing:{cypress.md,jest.md,playwright.md,vitest.md}|02-pages/02-guides/upgrading:{codemods.md,version-10.md,version-11.md,version-12.md,version-13.md,version-14.md,version-15.md,version-16.md,version-9.md}|02-pages/03-building-your-application/01-routing:{01-pages-and-layouts.md,02-dynamic-routes.md,03-linking-and-navigating.md,05-custom-app.md,06-custom-document.md,07-api-routes.md,08-custom-error.md}|02-pages/03-building-your-application/02-rendering:{01-server-side-rendering.md,02-static-site-generation.md,04-automatic-static-optimization.md,05-client-side-rendering.md}|02-pages/03-building-your-application/03-data-fetching:{01-get-static-props.md,02-get-static-paths.md,03-get-server-side-props.md,05-client-side.md}|02-pages/03-building-your-application/06-configuring:{12-error-handling.md}|02-pages/04-api-reference:{06-edge.md,08-turbopack.md}|02-pages/04-api-reference/01-components:{font.md,form.md,head.md,image-legacy.md,image.md,link.md,script.md}|02-pages/04-api-reference/02-file-conventions:{instrumentation.md,proxy.md,public-folder.md,src-folder.md}|02-pages/04-api-reference/03-functions:{catchError.md,get-initial-props.md,get-server-side-props.md,get-static-paths.md,get-static-props.md,next-request.md,next-response.md,use-params.md,use-report-web-vitals.md,use-router.md,use-search-params.md,userAgent.md}|02-pages/04-api-reference/04-config/01-next-config-js:{adapterPath.md,allowedDevOrigins.md,assetPrefix.md,basePath.md,bundlePagesRouterDependencies.md,compress.md,crossOrigin.md,deploymentId.md,devIndicators.md,distDir.md,enablePrerenderSourceMaps.md,env.md,exportPathMap.md,generateBuildId.md,generateEtags.md,headers.md,httpAgentOptions.md,images.md,logging.md,onDemandEntries.md,optimizePackageImports.md,output.md,pageExtensions.md,poweredByHeader.md,productionBrowserSourceMaps.md,proxyClientMaxBodySize.md,reactStrictMode.md,redirects.md,rewrites.md,serverExternalPackages.md,skipProxyUrlNormalize.md,skipTrailingSlashRedirect.md,trailingSlash.md,transpilePackages.md,turbopack.md,turbopackChunking.md,typescript.md,urlImports.md,useLightningcss.md,useTypeScriptCli.md,webVitalsAttribution.md,webpack.md}|02-pages/04-api-reference/04-config:{01-typescript.md,02-eslint.md}|02-pages/04-api-reference/05-cli:{create-next-app.md,next.md}|02-pages/04-api-reference/06-adapters:{01-configuration.md,02-creating-an-adapter.md,03-api-reference.md,04-testing-adapters.md,05-routing-with-next-routing.md,06-runtime-integration.md,07-invoking-entrypoints.md,08-output-types.md,09-routing-information.md,10-use-cases.md}|03-architecture:{accessibility.md,fast-refresh.md,nextjs-compiler.md,supported-browsers.md}|04-community:{01-contribution-guide.md,02-rspack.md}<!-- NEXT-AGENTS-MD-END -->
