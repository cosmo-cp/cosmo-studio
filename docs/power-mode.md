# Power Mode V1 design

Scope: Electron desktop. One saved layout belongs to the local desktop profile. Each panel holds a fresh or existing chat, including chats linked to different folders.

## Experience

Power Mode opens from standard chat inside the existing static renderer. Its full-viewport workspace hides the app shell while retaining the app-level providers. Use Cosmo’s background, muted, border, and focus tokens so Power Mode follows the standard light and dark themes. Use a flat toolbar with a text title, quiet save status, compact layout and shortcut controls, and a labeled exit. Give panels simple borders and keep the right-edge Add Chat strip as an icon control with an accessible name and tooltip. The shortcuts button uses the shared Cosmo dialog.

![Power Mode with two conversations](power-mode.png)

Use the existing HistoryPanel for the in-panel selector and the existing ChatConversationPane for the conversation. Extend HistoryPanel for inline focus, disabled results, and loading and error states. Extract the conversation-specific logic from the standard chat page state so both surfaces use the same model, agent, persona, tool approval, attachment, preview, and stop behavior. The standard chat page retains responsibility for selecting its active chat.

## Layout and interaction

Start with four panels and a 360 px minimum width. A panel ID remains stable when its conversation changes. A conversation can occupy one panel. Opening an already visible conversation focuses it. With four panels already open, opening standard chat’s selected conversation replaces the active panel’s binding and keeps the previous conversation’s session alive. Closing the final panel inserts an empty selector.

Use Dockview React for panel placement and divider geometry. Build presets from stable panel IDs, use one conversation per group, and keep maximization transient. Retain the existing validated layout preferences and restore sizes through Dockview. Scroll the workspace when the window cannot fit its panels.

## Conversation sessions

Reuse the app-level ChatSessionProvider and ChatSessionRegistry. A pane subscribes to its conversation’s AI SDK Chat instance. Store composer drafts and scroll position by conversation ID outside the pane. Keep attachment state and object URLs in the session until removal, deletion, or renderer shutdown. Scope file drops to the active composer in each Power Mode panel. Keep generation errors local to their conversation and let layout controls subscribe to status without subscribing to messages. Stop delegates to the selected chat session. Keep the existing backend run registry and workspace execution leases, including the workspace’s concurrent-session policy.

Panel changes and mode transitions stay within the same renderer session. The Electron transport currently returns null from reconnectToStream. For reload recovery, restore durable message history and validate supported transport behavior. Full reconnect requires a backend replay channel, bounded retention, and a separate cancellation path. [AI SDK stream recovery](https://ai-sdk.dev/docs/ai-sdk-ui/chatbot-resume-streams)

## Layout storage and authorization

Store the durable layout and its optimistic revision in the desktop PGlite database. Resolve the layout repository from the desktop Inversify container using the shared Core database manager. Use the window-scoped preload capability for validated reads and writes, and a profile-qualified local recovery copy for pending changes. Save only chat and panel IDs, ordering, sizing, preset and active panel. Validate restored preferences, recover deleted chats as empty panels, debounce writes by 500 ms, and flush on exit. Chat data remains in the existing desktop database. The desktop profile owns the layout independently of the chats’ linked folders.

## Verification

Desktop builds have no product analytics pipeline. Adoption metrics and stream replay are outside this desktop implementation.

- Unit-test schema validation, scoped restoration, duplicate chats, preset limits, focus transitions, drafts, and save and conflict handling.
- Integration-test concurrent generation, per-chat cancellation, panel removal and return, malformed requests, and invalid stored layouts.
- Cover Electron flows with Playwright, including resize and keyboard use, mode transitions during generation, restoration, theme, and narrow windows. Collect opening, panel creation, resize, and memory measurements.
- Use the local CI pipeline after implementation and tests. Include a UI screenshot in the PR and check GitHub Actions before handing off.
