# Power Mode chat header layout

At Dockview's minimum pane width, long titles can extend beyond the space available to them and cover neighboring controls. Search also needs enough room for an input and three navigation buttons while the panel actions are visible.

The shared chat header will let the Power Mode title button shrink and truncate its text. The panel actions will keep their full size. Opening search in Power Mode will add a full-width row below the title and panel actions. The standard chat toolbar keeps its inline search layout.

Extend the Electron Power Mode smoke test to measure control bounds in a narrow pane with a long title and verify that search and rename remain usable.

![Power Mode with a truncated chat title and search on a separate row](power-mode-chat-header.png)
