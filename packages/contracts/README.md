# Renderer API contracts

`contracts` defines the API shared by Cosmo Studio’s web renderer, Electron desktop app, and local HTTP service. The renderer uses a single typed API for request/response features such as chat history and settings. Desktop calls go through the preload bridge, and browser calls use an HTTP client provided by this workspace.

## Architecture

```mermaid
flowchart LR
    Controllers["Shared backend controllers"]
    Generator["API generator"]
    Contracts["Renderer API types"]
    Preload["Electron preload client"]
    HTTP["Browser HTTP client"]
    Manifest["HTTP controller manifest"]

    Controllers --> Generator
    Generator --> Contracts
    Generator --> Preload
    Generator --> HTTP
    Generator --> Manifest
```

The generated interfaces keep method names, arguments, and results aligned across the two runtimes. The desktop client calls Electron over IPC, while the browser client calls the HTTP service over RPC. Live chat responses use the renderer’s chat transport to receive incremental updates through the active runtime.

The shared backend controllers are the source for the API surface, so backend changes can update both clients together. [Shared backend workspace](../backend-common/README.md)

With Tasks enabled and full tool access, select a workspace in chat to list and inspect its registered tasks. Review title edits, instruction changes, comments or closure inline. Running and closed tasks are read-only. Reviews expire after ten minutes. See [chat task management](../../docs/specs/chat-task-management.md).

Generate createPlan from TaskController. Keep execution on its separate RPC. See [chat delegation](../../docs/specs/chat-delegation.md).
