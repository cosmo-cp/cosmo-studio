# Task browsing

Keep List as the default. Share the filtered task array and selection callback across all three views. Keep the mode and displayed month mounted while inspecting details. Provide a way back to the full board. Bound both panes to the shell and allow native scrolling inside each results or detail region.

Kanban shows the six lifecycle states in order. Cards open details. Moving cards could imply starting or cancelling work, so existing detail actions retain control of transitions.

Calendar groups tasks by their next scheduled run date (`nextRunAt`) in local time, falling back to creation timestamps when unscheduled. Navigate by whole months from day one, including across year boundaries. A task opens the same details as in List.

Verify shared filtering, keyboard selection, return to results, empty months, month rollover and overflow with long content.
