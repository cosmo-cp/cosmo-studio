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

Persona chat uses the selected model or ACP agent and the persona instructions. MCP access can include all enabled servers, selected servers, or none; the server selection is passed to the model tool registry or the ACP session. When individual MCP tools are deselected for an ACP agent, a loopback MCP proxy restricts discovery and calls to the selected tools within the permitted servers; the agent must support HTTP MCP servers. The proxy lives with the pooled agent session. ACP agents may also expose their own capabilities independently of these MCP settings. Existing personas without an intelligence selection continue to use the chat selection until edited.

The shared request controllers also define the API that the renderer uses. The generator derives the client interfaces and transport bindings from those definitions. [Contracts workspace](../contracts/README.md)

## Related workspaces

- [Electron desktop app](../../apps/cosmo-desktop/README.md)
- [Local HTTP service](../../apps/cosmo-http/README.md)
- [Web renderer](../../apps/cosmo-web/README.md)

Agent model and effort discovery leases the chat’s ACP session configuration and returns its advertised model and `thought_level` choices, including legacy ACP model lists. Before a chat turn, selected configuration IDs and values are checked against that session again; the model is applied before the thought level.
