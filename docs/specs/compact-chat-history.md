# Compact chat history

Use a single truncated title per chat in both history views. Keep date groups, search, selection, context actions and running or pinned indicators. Omit the message excerpt and individual timestamp. Workflow rows retain their summaries.

The Power Mode selector derives a disabled reason from membership in the current open chat IDs. The shared row exposes aria-disabled and remains focusable for the “Chat already opened” tooltip. Ignore clicks, Enter and Space until the ID leaves the set. Keep the existing disabled behavior for rows without a reason.

Verify the compact chat view, workflow summaries, tooltip on focus and hover, blocked activation and selection after closing a panel. No persistence or transport changes.
