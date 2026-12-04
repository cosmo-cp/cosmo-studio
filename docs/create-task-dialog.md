# Create Task dialog

## Interaction

The form follows the order people describe a task. Title and Instructions come first, followed by Workspace and Run with. Workspace defaults to the existing registered-workspace picker, which can also add a workspace. A text button switches to a path field for one-off folders. Another button returns to the picker.

Run with displays the current selection beside the shared Model and Agent controls. Start with the first configured model, or the first enabled agent when no models are configured. Require a valid choice before creating a task and let the existing selector link to provider or agent settings when those lists are empty.

Keep the header and actions visible while the fields scroll in short windows. Preserve native field labels and use fieldset legends for the grouped controls.

## Implementation

Keep the form in the renderer with local state. Resolve the current execution target against provider and agent props and map it to the existing task payload. Match manually entered paths to registered workspaces using their raw or canonical path. For picker selections, use the workspace ID and let the backend resolve the canonical path, including immediately after workspace creation.

Keep the form mounted while the create mutation runs. The parent closes the dialog on success, and the draft resets when the dialog closes. A failed request leaves the values available for retry.

## Verification

Exercise configured defaults, manual paths, registered-workspace matching, agent selection, missing execution options, retry, and dismissal. Inspect the layout at desktop and short mobile sizes.
