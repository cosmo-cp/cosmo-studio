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

- Keep stream assembly and provider selection in `ChatStreamingService`. Agent model and effort discovery must use the same chat, workspace, persona, and tool restrictions as the turn, and selected ACP options must be revalidated against the leased session. Persona intelligence overrides the chat selection, and persona MCP server access applies to model tools and ACP session configuration. When individual tools are selected for an ACP chat, `AcpMcpProxy` filters discovery and calls over loopback for the lifetime of the pooled session; agents must support HTTP MCP servers. Coordinate delivery changes with `StreamingChatController` for Electron and `ChatHttpController` for HTTP. Preserve per-chat run ownership, cancellation, and cleanup on completion, abort, or error.
- Use the shared `WorkspaceExecutionLockService` for chat and task execution leases. Keep its runtime binding singleton-scoped and preserve overlap checks for parent and child paths and release on cancellation or failure. Concurrent sessions are allowed only for the same workspace path when the new execution opts in; keep all leases tracked for workspace lifecycle checks.
- `agent-workspace-changes.ts` compares Git working-tree changes against the start of each ACP chat turn. Preserve pre-existing edits in the baseline. Stream file summaries with the response and retrieve saved patches on demand through `MessageController.getFileDiff`.
- Capture the selected workspace path once for the turn and store it with both messages. Persist the renderer's user message UUID as the message primary key and reuse the original user row on retry.
- Use the same MCP server identifiers for direct and proxied ACP sessions across all agents. Derive them from the saved display names using ASCII letters, digits, underscores, and hyphens, and resolve name collisions within the session. The identifiers belong to ACP session configuration. MCP tool names and saved display names retain their original values.
- Route signed-in HTTP MCP servers through the existing Cosmo client over the loopback proxy. Exclude unavailable MCP servers before ACP startup. When startup identifies a failed configured server, discard the failed process and retry with the remaining servers before sending the prompt.
- Keep workflow execution and progress streaming reusable by the desktop handlers in `WorkflowController` and the HTTP handlers in `WorkflowRunHttpController`.
- Coordinate changes to shared dependency bindings in both [the desktop container](../../apps/cosmo-desktop/src/inversify.config.ts) and [the HTTP container](../../apps/cosmo-http/src/http-container.ts).

## Verification

Run Git and filesystem integration tests on Windows, macOS, and Linux. Use native paths for filesystem operations and Git's forward-slash paths for Git output assertions. Give subprocess-heavy tests an explicit timeout that accounts for CI load. Wait for Git and filesystem work to settle before removing fixtures, and use bounded retries for transient file locks.

Run `pnpm --filter backend-common run test` and `pnpm --filter backend-common run lint` from the repository root. Run `pnpm run typecheck` and follow the repository verification workflow for code changes. Add controller tests for request validation and service tests for success, failure, and cancellation paths affected by the change. For API or streaming changes, cover the runtime entry points and generated clients as applicable.

Keep chat task proposals subject to the Tasks flag and persona permissions. Only a reviewed submission may save a task. Preserve the draft request UUID across retries and keep execution separate. See the chat task spec in the repository docs/specs directory.

Keep [chat task management](../../docs/specs/chat-task-management.md) scoped to the registered chat workspace. Tools can propose changes. Only an explicit confirmation may consume the server-held review ID. Preserve atomic version checks and keep execution separate.

Only accept text steps from chat tools. Use the existing success-only handoff for execution. See [chat delegation](../../docs/specs/chat-delegation.md).

Keep notification events tied to backend decisions and settled attempts. Use the generated inbox API for both transports. Keep external copy generic and navigation separate from execution. See `docs/specs/notification-design.md` at the repository root.
