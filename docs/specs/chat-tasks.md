# Phase 1 · Create a task in Studio chat

An explicit request can produce one editable proposal per interactive user turn. Model tools and ACP agents with HTTP MCP support share a strict text-only schema. Require the persisted Tasks flag and unrestricted persona access. Never register in automation. Keep the ACP callback scoped to the active lease and partition cached sessions by capability. Deliver the proposal as finish metadata across both transports. Unsaved proposals are transient.

The shared composer (including Power Mode) offers /task with optional instructions as a local fallback. Seed a bare command with recent context. Review title, instructions including acceptance criteria, workspace and runtime using the Tasks form. Only confirmation invokes the existing SWR mutation. Cancel discards locally. Show a link to the selected task on success and retain input on failure. Never start execution.

Use the user turn UUID or a new manual draft UUID as a retry key. Enforce uniqueness atomically using the existing task primary key. Reject conflicting content. No transcript, path, identity or runtime supplied by a tool is trusted. Studio scopes only. Cloud authorization and task management are separate work.

Verify schema rejection, feature and persona gating, proxy dispatch, retry and conflict behavior, editing, cancellation and navigation. Exercise local CI and capture the renderer in Electron.

Saving or cancelling a manual draft clears only that draft. Keep the previous assistant proposal dismissed so a manual save leaves its receipt visible.
