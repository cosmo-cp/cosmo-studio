# Cosmo Web agent guide

Follow the [root agent guide](../../AGENTS.md) for repository-wide rules. This workspace owns the user interface shared by the Electron and HTTP runtimes.

## Runtime and process boundaries

- Read the installed Next.js docs before changing routing, rendering, or build behavior. The App Router uses `output: 'export'` and `trailingSlash: true` in [`next.config.ts`](next.config.ts), producing static files in `out/`. Keep backend requests and secrets out of the Next.js runtime. Server Components can render at build time. Use Client Components for browser APIs, hooks, and interactive state.
- Keep Node.js and Electron APIs out of renderer code. Use `import type` for `core/dto` types so domain services and persistence code stay out of client bundles.
- Build or start the renderer for the appropriate host. `NEXT_PUBLIC_COSMO_BACKEND=electron|http` selects the adapter. HTTP development points to `http://127.0.0.1:4000/api`. HTTP production uses `/api`. Both packaging builds use Webpack for the static export.
- Access request/response APIs through [`src/lib/store/app-data-source.ts`](src/lib/store/app-data-source.ts). It resolves the desktop preload bridge or the browser-safe HTTP client from `contracts/api`. Keep `window.api` and backend-specific branching out of feature hooks and presentation components.
- Route enterprise UI registrations through [`src/lib/extensions.ts`](src/lib/extensions.ts). The `@ee/*` alias resolves to private extensions where present or to the OSS stubs.
- MCP settings request OAuth sign-in and read connection status through feature hooks. The backend owns callbacks and credentials. In HTTP mode the data source reserves the consent tab synchronously on the sign-in click. Electron opens the system browser from the main process.

## Where to make changes

| Change | Start here |
| --- | --- |
| Routes and layouts | `src/app/`. Use the `(main)` group for pages that belong in the sidebar and header shell. Update `src/components/app-sidebar.tsx` when a page needs a sidebar entry and follow its existing link patterns. |
| Reusable UI and feature orchestration | Put reusable components in `src/components/`. Keep feature-specific state, API hooks, and `use-*-page-state.ts` orchestration under `src/features/`. Keep route components focused on composition. |
| Shared helpers | Use `src/lib/` and extend `src/lib/utils.ts` for small generic helpers. |
| Queries and mutations | Use feature-owned `*-api.ts` modules with `useBackendQuery` and `useBackendMutation` from `src/lib/store/backend-hooks.ts`. Follow the shared cache invalidation and error handling patterns. |
| Renderer state and feedback | `src/app/store-provider.tsx` owns the bounded Zustand store and SWR cache. Keep Zustand slices focused on renderer-only state. Use `src/lib/store/ui-feedback-store.ts` and `src/components/ui-feedback-host.tsx` for toasts. |
| Chat streaming | `src/chat-transport.ts` selects per-request Electron IPC or AI SDK HTTP streaming at `POST /api/chat`. Give each Electron generation its own channel and remove listeners when it finishes. `ChatSessionProvider` keeps sessions alive across navigation. Preserve active messages when loading stored history. |
| Provider logo assets | `scripts/download-provider-logos.ts` downloads SVG assets into `public/providers/`. Run it with `pnpm --filter cosmo-web run download-provider-logos` from the repository root. |

## Power Mode

Keep Power Mode outside the application shell and reuse `ChatView`, `HistoryPanel`, and the chat session registry. Use SWR backend hooks with the generated Power Mode RPC client in both runtimes. Dockview owns live layout geometry. Save sizing preferences to the local database and keep pending edits in renderer memory. Session drafts and execution state remain keyed by chat ID.

## UI conventions

- The chat page docks the desktop file preview beside the conversation. Generate a UUID for each new user message and use it for persistence and local file previews. Render image blobs through temporary object URLs in image elements and revoke them on unmount. The preview hook indexes unified patches as chunks arrive, and the preview pane renders the visible rows in Diff or Raw view. The browser continues to display local file references as text.
- Full-screen previews keep the shadcn workspace tree on the left and live workspace Git changes on the right. Pass the preview's message ID to both sidebars and preserve it when opening another file or live diff. Open the selected file's ancestor folders and fetch folder entries on expansion.

- Use `src/components/intelligence-selector.tsx` (with shared identifier helpers in `src/lib/intelligence.ts`) as the single model and ACP agent selector across chat, tasks (create, edit, and task plan review), and persona forms. All callers share the searchable `<Popover>` + `<Command>` lists and `intelligenceSelectorGroupClass` styling. Chat and persona pass `reasoning` and `agentThought` to render the effort slider and ACP agent options inside the popovers instead of duplicate inline `<select>` controls. Agent model and thought choices use agent-advertised values (on demand from the chat’s ACP session in chat, or via `useAcpAgentOptionsQuery` in persona). Persona selections store models as `provider:model` and agents as `agent:<id>`.
- Compose the existing shadcn/Radix primitives, Tailwind CSS v4, and semantic tokens in `src/app/globals.css`. Use `lucide-react` icons and `next-themes`. Chat UI composes these primitives and the workflow canvas uses React Flow. Leave the vendored primitives in `src/components/ui/` unchanged and cover their usage in feature tests.
- Verify light and dark themes, keyboard navigation, visible focus, labels and tooltips on icon-only controls, and small-window layouts. Pair color cues with text or icons. Preserve safe Markdown rendering.
- Use SWR for cacheable requests, start independent requests concurrently, and keep expensive client dependencies out of routes that do not need them.

## Verify changes

- From the repository root, run `pnpm --filter cosmo-web test` and `pnpm --filter cosmo-web lint` for focused checks. Use the React Testing Library setup and injectable data source in `src/test/` for component and feature behavior. Follow the root guide for broader checks.
- Run `pnpm run dev` for the desktop flow or `pnpm run dev:http` for the browser flow. Check changed routes, keyboard access, and layout at narrow widths. Add Playwright Electron coverage for success and failure paths of critical flows.
- Run `pnpm --filter cosmo-web run dev` from the root to start the Electron-mode renderer on its own.
- Check affected exports with `pnpm --filter cosmo-web run build:electron` and `pnpm --filter cosmo-web run build:http`. Run export builds sequentially because they write to the same `out/` directory.

Keep chat task proposals subject to the Tasks flag and persona permissions. Only a reviewed submission may save a task. Preserve the draft request UUID across retries and keep execution separate.

Keep chat task management scoped to the registered chat workspace. Tools can propose changes. Only an explicit confirmation may consume the server-held review ID. Preserve atomic version checks and keep execution separate.

Keep each assignment editable before saving. Recheck the saved chain before starting it.

Keep notification events tied to backend decisions and settled attempts. Use the generated inbox API for both transports. Keep external copy generic and navigation separate from execution.

Keep task views on the shared filtered collection and preserve selection across layouts. Calendar uses local creation dates. Kanban drops pass the dragged task ID to the same manual status override used by task details. Keep in-progress cards locked and wait for the refreshed task collection before moving a card.

Keep notification settings window-scoped and argument-free. Only Electron selects the native panel. Preserve manual browser and desktop instructions.

Keep live task text scoped to an open viewer and a single execution. Exclude reasoning and tool payloads. Closing a viewer must leave execution unchanged.
