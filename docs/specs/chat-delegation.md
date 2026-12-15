# Phase 3 · Delegate a sequence from chat

Extend create_task with ordered followUps for explicit multi-task requests in model and ACP chats. Preserve single drafts. Accept only work descriptions from the model. Derive stable UUIDs from the turn and ordinal for retries. Limit a plan to ten steps. Reuse the Tasks and persona gate in Chat and Power Mode.

Review each step with the existing form and explicitly select or accept its workspace and agent or model. Show a summary before saving. Cancel discards the entire unsaved plan. A strict shared RPC validates each choice and resolves registered workspace paths. Insert the chain in one transaction, reject partial collisions and return identical retries. Saving never starts work.

Require a separate Start sequence action. Re-read the saved sequence and check assignments, instructions, status and links before dispatching the first task. Use existing workspace leases and success-only nextTaskId handoff. This is a linear pipeline, without parallel branches. Existing Tasks controls remain authoritative for later edits and cancellation. Show live status and latest outcome in the composer. Persist tasks and links, keep review UI transient.

Verify malformed proposals, duplicate submissions, rollback, explicit start and progress with focused tests and an offline Electron model fixture. Run the HTTP build and local CI before review.
