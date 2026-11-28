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

The shared request controllers also define the API that the renderer uses. The generator derives the client interfaces and transport bindings from those definitions. [Contracts workspace](../contracts/README.md)

## Related workspaces

- [Electron desktop app](../../apps/cosmo-desktop/README.md)
- [Local HTTP service](../../apps/cosmo-http/README.md)
- [Web renderer](../../apps/cosmo-web/README.md)
