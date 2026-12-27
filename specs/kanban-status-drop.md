# Change task status on the Kanban board

Users can drag a card into any other status column, including an empty one. Dropping changes the dragged task through the same manual override as the keyboard-accessible detail menu. An in-progress task stays locked. A drop never starts or cancels execution.

The Studio renderer owns the native drag interaction. The board tracks its source and highlights the hovered destination. It ignores unrelated drags, cancelled drags, same-column drops and cards that disappear or start running during a drag. The page supplies the override mutation and its pending state. Existing filters, selection, task ordering, backend validation, notifications and cache refresh continue to apply. A failed save leaves the persisted card in place.

Cover valid and rejected drags in renderer tests. Exercise a real cross-column move, persistence and keyboard selection in the Electron task views fixture. Document the gesture alongside task views. The feature reuses the existing RPC and database schema. Reverting the renderer change removes the gesture and preserves saved statuses.
