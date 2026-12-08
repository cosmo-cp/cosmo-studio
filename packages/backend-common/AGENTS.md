# `backend-common` agent guide

Read the [repository guide](../../AGENTS.md) and the [shared package guide](../AGENTS.override.md) before changing this workspace. The [README](README.md) describes how the package fits into the two runtimes.

## Where changes belong

| Area | Responsibility |
| --- | --- |
| `controllers/` | Renderer-facing handlers and the argument schemas used by the transport dispatchers. |
| `ipc/Decorators.ts` | Metadata consumed by the Electron IPC registry, HTTP RPC dispatcher, and API generator. |
| `services/` | Shared runtime orchestration for chat streaming, ACP agent sessions, task execution, workflow runs, and workspace leases. |
| `flags/experimental.ts` | Backend evaluation of experimental feature flags. |
| `types.ts` | Dependency injection identifiers for the shared runtime. |

Keep persistence, domain DTOs, and provider configuration in [core](../core/AGENTS.md). Use its injected platform interfaces and `getCoreLogger()` for shared code. Keep Electron and NestJS runtime imports inside their respective apps. The shared controllers that handle desktop streaming use type-only Electron imports.

## Changing the renderer API

1. Start in the relevant controller. Use `@IpcHandler` for request/response methods shared by Electron and HTTP, `@IpcOn` for desktop events, and `@IpcRendererOn` for desktop stream listeners.
2. Attach a Zod tuple schema to each inbound handler, including an empty tuple for methods with no arguments. Validate structured inputs with strict object schemas. Keep deeper domain checks in the owning service and return serializable, redacted DTOs.
3. For a new controller, register its constructor and source path in [the API generator](../../scripts/generate-api.ts) and bind it as `TYPES.Controller` in [the desktop container](../../apps/cosmo-desktop/src/inversify.config.ts). HTTP registers the shared RPC controllers from the generated manifest.
4. Run `pnpm run generate-api` from the repository root. Review the generated contracts, desktop preload files, and HTTP manifest together. See the [contracts guide](../contracts/AGENTS.md).

## Changing execution behavior

Start the shared task schedule dispatcher after interrupted-task reconciliation. Use the task execution lease and database claim for scheduled dispatch. See [the scheduling design](../../docs/task-scheduling.md).

- Keep stream assembly and provider selection in `ChatStreamingService`. Agent model and effort discovery must use the same chat, workspace, persona, and tool restrictions as the turn, and selected ACP options must be revalidated against the leased session. Persona intelligence overrides the chat selection, and persona MCP server access applies to model tools and ACP session configuration. When individual tools are selected for an ACP chat, `AcpMcpProxy` filters discovery and calls over loopback for the lifetime of the pooled session; agents must support HTTP MCP servers. Coordinate delivery changes with `StreamingChatController` for Electron and `ChatHttpController` for HTTP. Preserve per-chat run ownership, cancellation, and cleanup on completion, abort, or error.
- Use the shared `WorkspaceExecutionLockService` for chat and task execution leases. Keep its runtime binding singleton-scoped and preserve overlap checks for parent and child paths and release on cancellation or failure. Concurrent sessions are allowed only for the same workspace path when the new execution opts in; keep all leases tracked for workspace lifecycle checks.
- Keep workflow execution and progress streaming reusable by the desktop handlers in `WorkflowController` and the HTTP handlers in `WorkflowRunHttpController`.
- Coordinate changes to shared dependency bindings in both [the desktop container](../../apps/cosmo-desktop/src/inversify.config.ts) and [the HTTP container](../../apps/cosmo-http/src/http-container.ts).

## Verification

Run `pnpm --filter backend-common run test` and `pnpm --filter backend-common run lint` from the repository root. Run `pnpm run typecheck` and follow the repository verification workflow for code changes. Add controller tests for request validation and service tests for success, failure, and cancellation paths affected by the change. For API or streaming changes, cover the runtime entry points and generated clients as applicable.
