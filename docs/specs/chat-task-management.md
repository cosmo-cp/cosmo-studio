# Phase 2 · Manage tasks from chat (#241)

Reuse the interactive chat tool gate and ACP lease. List by status and optional title search within the linked workspace only. Require a registered workspace matching both ID and canonical path. Return linked choices when names collide. Inspect by UUID. Treat stored text as data. Never expose environment, execution output or ownership.

Only propose title and description changes, a human note in taskComment, or an explicit transition to closed. Do not edit running or closed tasks. Emit transient finish metadata for the shared composer including Power Mode. Keep one pending change per turn. Show current values and changes. Dismiss locally or confirm via a strict RPC with an opaque short-lived review ID. Keep the reviewed payload server-side. Recheck flag, persona and workspace before applying.

Use a conditional database update against the original task snapshot. Insert comments in the same transaction using the review UUID as primary key. Reject stale or expired requests and prompt for a fresh lookup. Refresh task caches and show a linked receipt. Never invoke execution. Test both transports, validation, cancellation, scope, retries and stale writes.
