# Core

Core is the shared domain and data layer for Cosmo Studio. The Electron app and the local HTTP service use it to apply the same business rules and work with the same database schema. Each runtime opens its own local database by default.

## What Core owns

- **Domain behavior.** Core manages conversations, personas, commands, provider settings, workspaces, tasks, workflows, and other persisted app data. It also manages model discovery, agent definitions and installation, and integrations such as MCP tool discovery.
- **Local persistence.** Repositories use Drizzle ORM with PGlite, an embedded PostgreSQL database. The checked-in SQL and Drizzle metadata live in [`migrations/`](migrations/). Both runtimes apply that history when they open their databases.
- **Platform interfaces.** Core defines interfaces for concerns such as credential storage and logging. Each runtime supplies its own adapters where needed.

## How it fits together

```mermaid
flowchart LR
    Desktop["Electron runtime"] --> Backend["Shared backend"]
    HTTP["Local HTTP runtime"] --> Backend
    Backend --> Services["Core domain services"]
    Services --> Repositories["Core repositories"]
    Repositories --> Database["PGlite via Drizzle ORM"]
    Services --> Integrations["Model providers and integrations"]
    Services --> Platform["Platform interfaces"]
    Repositories --> Platform
```

The [shared backend](../backend-common/README.md) connects Core to app requests and coordinates live operations such as chat streams and task execution. Core owns the rules and records those operations depend on. The [Guardrails package](../guardrails/README.md) provides the text checks that Core configures for chat.

Registry binary installations live under `~/.cosmo-studio/acp-agents/<agent_name>-<version>/`. Names are sanitized for portable paths, and an installation marker identifies the downloaded distribution for reuse and removal. Uninstall also recognizes the previous `agent-<random>` directory format when it is referenced by an agent record. The Electron and HTTP runtimes share this directory even though their databases are separate.

## Guardrail evaluation cache

The guardrail service shares evaluation results between the early chat input check and the model middleware. It reads the active settings on each evaluation and hashes the exact text, message role, and policy settings. Unchanged history and concurrent requests with the same inputs reuse the same scan. Edited or redacted text has its own key and is evaluated on its first use. [GuardrailsService.ts](services/GuardrailsService.ts)

Each backend process keeps up to 512 results in memory and evicts the least recently used entry as needed. Cached results hold findings and any retained redacted output. The service reconstructs the original-text field from the current request. Failed scans, blocked results with partial redactions, and redacted strings longer than 16,384 UTF-16 code units are discarded after evaluation. Disabled guardrails bypass the cache. Saving settings clears it, and restarting the process starts with an empty cache.

The tests verify reuse across the chat input check and middleware, policy changes, redaction, retry, and eviction. [GuardrailsService.test.ts](services/GuardrailsService.test.ts)

For development conventions and verification commands, see the [Core development guide](AGENTS.md).

## Chat tasks

Enable experimental Tasks and use an unrestricted chat. Ask a tool-capable model or HTTP MCP agent to create a task, or type `/task` followed by instructions. A bare command uses the latest message locally. Review the workspace, runtime and instructions before saving. Drafts are temporary. Confirming retries with the same request UUID creates one task and never starts execution.

With Tasks enabled and full tool access, select a workspace in chat to list and inspect its registered tasks. Review title edits, instruction changes, comments or closure inline. Running and closed tasks are read-only. Reviews expire after ten minutes.

Insert all plan rows together and reject partial ID collisions.

## Experimental notifications

Enable Notifications under Experimental. Use Personalization → Notifications to opt into system alerts on each device. Each Studio database has one local inbox that requires no sign-in. The inbox stores event references for chat, agent, task and workflow activity. A running renderer checks for updates. System delivery depends on browser or OS permissions.

## Workspace Memory

Core defines the Drizzle/PGlite domain tables (`WorkspaceMemoryState`, `WorkspaceMemoryEntry`, `WorkspaceMemorySource`, `WorkspaceMemoryReceipt`), validation helpers, deterministic selection and Markdown export builders, source provenance checks, and workspace-locked transactions for Workspace Memory V1. The preview flag (`WORKSPACE_MEMORY_PREVIEW_ENABLED = false`) remains off by default until release gates in [workspace-memory-release.md](../../specs/workspace-memory-release.md) pass.

New message workspace snapshots record `registrationId` and `registrationEpoch` alongside `path`. Legacy rows without those keys are treated as uncertain provenance for memory capture, while explicit nulls with a null path identify genuinely unassigned turns. Relocations and removals serialize on the `Workspace` row lock, require explicit review when memory is present, rotate the registration epoch on canonical path changes or clears, and preserve existing data across migrations and re-opens.

