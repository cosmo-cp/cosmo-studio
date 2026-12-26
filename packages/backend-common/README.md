# Shared backend runtime

`backend-common` gives Cosmo Studio’s Electron desktop app and local HTTP service the same backend behavior. Both runtimes use these controllers for renderer requests and the same execution services for chat, background tasks, and workflows. This keeps behavior consistent across the two ways of running Cosmo Studio.

## Architecture

```mermaid
flowchart TD
    UI["Cosmo Studio renderer"]
    Desktop["Electron IPC"]
    HTTP["NestJS HTTP"]
    Controllers["Shared request controllers"]
    Runtime["Shared execution and streaming services"]
    Core["Core domain services and persistence"]

    UI --> Desktop
    UI --> HTTP
    Desktop --> Controllers
    HTTP --> Controllers
    Desktop -->|Streaming| Runtime
    HTTP -->|Streaming| Runtime
    Controllers --> Runtime
    Controllers --> Core
    Runtime --> Core
```

Electron and HTTP each deliver responses through their own transport. Shared execution services assemble chat streams, manage Agent Client Protocol (ACP) sessions, execute tasks and workflows, and coordinate workspace access for chat and task runs that could otherwise touch the same directory at the same time. Core supplies the domain services and persistence used by both runtimes. [Core workspace](../core/README.md)

ACP agent chats and background agent tasks receive installed Cosmo skill instructions and resource directories on each run. When a chat persona is active, only its selected installed skills are included. Model calls do not receive Cosmo skills.

Chat with a model or ACP agent uses all enabled MCP servers by default. Persona chat uses the selected model or ACP agent and the persona instructions. Persona MCP access can include all enabled servers, selected servers, or none; the server selection is passed to the model tool registry or the ACP session. When individual MCP tools are deselected for an ACP agent, a loopback MCP proxy restricts discovery and calls to the selected tools within the permitted servers; the agent must support HTTP MCP servers. ACP agents also use the loopback proxy for signed-in HTTP MCP servers so Cosmo can use its saved OAuth grant without passing credentials to the agent. The proxy lives with the pooled agent session. ACP agents may also expose their own capabilities independently of these MCP settings. Existing personas without an intelligence selection continue to use the chat selection until edited.

Cosmo skips MCP servers with a known connection or sign-in failure when starting an ACP session. If the agent reports that a configured MCP server failed to initialize, Cosmo retries session startup without that server and keeps the other selected servers.

The shared request controllers also define the API that the renderer uses. The generator derives the client interfaces and transport bindings from those definitions. [Contracts workspace](../contracts/README.md)

## Related workspaces

- [Electron desktop app](../../apps/cosmo-desktop/README.md)
- [Local HTTP service](../../apps/cosmo-http/README.md)
- [Web renderer](../../apps/cosmo-web/README.md)

Agent model and effort discovery leases the chat’s ACP session configuration and returns its advertised model and `thought_level` choices, including legacy ACP model lists. Before a chat turn, selected configuration IDs and values are checked against that session again; the model is applied before the thought level.

Workspace execution leases default to exclusive access. A workspace can opt into concurrent sessions; active sessions remain tracked and overlapping parent or child workspaces remain exclusive. Enabling concurrency allows new executions even if an exclusive execution is already active; disabling it blocks new executions until active leases finish.

Chat turns save the selected workspace path, `registrationId`, and effective `registrationEpoch` with their messages (explicit nulls when genuinely unassigned, and path-only null when a referenced workspace could not be resolved). Desktop file links use that saved workspace when previewed from the conversation. The workspace tree and live Git changes follow the chat's current selection.

The renderer generates each user message's UUID. The backend stores that UUID as the message ID and keeps the original user message and workspace snapshot when the message is retried.

## Chat tasks

Enable experimental Tasks and use an unrestricted chat. Ask a tool-capable model or HTTP MCP agent to create a task, or type `/task` followed by instructions. A bare command uses the latest message locally. Review the workspace, runtime and instructions before saving. Drafts are temporary. Confirming retries with the same request UUID creates one task and never starts execution.

With Tasks enabled and full tool access, select a workspace in chat to list and inspect its registered tasks. Review title edits, instruction changes, comments or closure inline. Running and closed tasks are read-only. Reviews expire after ten minutes.

Only accept text steps from chat tools. Use the existing success-only handoff for execution.

## Experimental notifications

Enable Notifications under Experimental. Use Personalization → Notifications to opt into system alerts on each device. The local inbox stores event references for chat, agent, task and workflow activity. A running renderer checks for updates. System delivery depends on browser or OS permissions.

## Live task output

While a task runs, choose **Show live output** in task details to follow new response text. Closing clears the view without stopping the task. Reopening starts fresh. Long views retain the latest text. The final task comment is saved as usual. The generated task API opens and drains an in-memory reader in TaskExecutionService. Disconnected readers expire after 30 seconds.

## Workspace Memory

`WorkspaceMemoryController`, `MemoryApplicationService`, `ReviewRegistry`, `DraftService`, and `TurnReviewService` expose offline management, Markdown export, reviewed message capture, single tool-free AI-assisted draft generation, and verified tool-free first-turn dispatch across Electron IPC and HTTP. All review handles are caller-bound and single-use, and `ChatStreamingService` disables tools, attachments, and ACP when a memory review ID is attached.
