# Studio notification delivery

[Product requirements](notifications.md)

Use one database inbox per local runtime. Foreign keys remove events when their source disappears. A unique transition key protects retries. Services publish after business updates. Notification exceptions are isolated and logged. A crash between writes can lose an event, so transactional recovery remains a release gate.

Chat uses response IDs and structured approval events. Tasks use execution IDs and suppress successful intermediate handoffs. Workflows use run IDs and approval visits. Keep decision resolution separate from read state. Only the local identity can use this adapter. Multi-user deployments require a tenant-specific implementation before enablement.

Expose strict generated RPC operations. The shared bell in the shell and Power Mode polls the newest 50 inbox records once a second using SWR and refreshes on focus. Older records remain available through cursor pagination. Compare actual active work with document focus and modal visibility. Use the feedback host in Cosmo and the renderer Notification API for opted-in background delivery. Keep content out of notifications. Navigation reuses existing selection state and never submits decisions.

Verify storage, validation, source mapping, focus, duplicate delivery, permission denial and navigation. Run the repository CI script after tests. Gate rollout on the acceptance matrix in the PRD.

## Pilot boundaries

The Notifications experiment defaults off. It stops new records and hides delivery when disabled. Existing records remain available after re-enabling. System notifications require separate device opt-in. Review the following before general availability.

- Presentation is best effort. Tabs coordinate via a foreground heartbeat and Web Locks where available. After ten seconds, missed outcomes remain in the inbox without a system replay. Bursts beyond the live page can require paging to find a decision.
- Chat approval requests and review forms depend on live session state. The inbox never reconstructs executable actions. A new turn clears outstanding prompts in the chat. A workflow click shows recorded run events. The existing runner has no approval submission API. Task clicks open current details and comments.
- A local identity guard prevents use by authenticated tenant identities. Cloud delivery, reviewer assignment, policy, revocation and replica failover need a downstream implementation and isolation tests.
- Confirm native delivery on all supported platforms, reconnect behavior, inactive panel handling and failure recovery before removing the flag.

## Verification

Run `node e2e/notifications.mjs` from the desktop workspace using the isolated Electron setup in its README. Set `COSMO_TEST_SCREENSHOT` to an absolute path outside the repository to capture the populated inbox. This test creates a workflow, checks the unread badge, opens the exact run and verifies the badge clears.
