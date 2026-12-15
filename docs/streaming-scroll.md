# Streaming chat scroll position

A chat should follow growing replies until the reader scrolls away. Returning to the bottom or sending a message resumes following. Reopening a chat should restore its saved reading position.

The scroller reapplies its initial position whenever that option changes. Reading the live session offset during every render can switch the option to start during generation.

Snapshot the offset when Messages opens a chat. Use that snapshot for both the initial position and the restoration frame. Continue recording scroll events for future visits. Leave active scrolling and resize handling to the existing scroller in both chat layouts.

Exercise a growing reply, a saved position above the bottom, reopening, and returning to the end. Verify that streaming never changes the mounted scroller's initial position.

![Electron viewport following the final paragraph of a simulated reply](./streaming-scroll.png)
