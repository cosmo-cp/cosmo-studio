# Release notes

## v1.1.9

v1.1.9 expands Tasks and Workflows, adds an opt-in notification inbox, and improves chat, Power Mode, and model selection.

### Tasks and Workflows

- Create a task from chat with inline review. Ask a tool-capable model or HTTP MCP agent to create one, or type `/task` followed by the instructions. Review the workspace, runtime, and instructions before saving.
- Manage workspace tasks from chat and Power Mode. Review proposed changes before they are saved, and edit a task’s title, instructions, workspace, worker, or schedule before starting it.
- Review, save, and start sequential task plans from chat. Plan creation and execution remain separate actions.
- Schedule task execution when creating or editing a task. Choose a single execution now, a one-time date and time, or a recurring time on selected days within a start and end window.
- Browse the same filtered tasks in List, Kanban, and Calendar views. Calendar groups tasks by their next scheduled run date in local time when available.
- Drag a card between Kanban status columns to save a manual status change. The same action is available from the task’s **Change status** control for keyboard users. Moving a card never starts or cancels execution, and in-progress cards stay locked.
- Choose **Show live output** in task details while a task runs to follow new response text. Closing the view leaves the task running; reopening starts a fresh live view. Reasoning, prompts, and tool arguments are not shown.
- Tasks now require an explicit completion verdict before they are marked done.

### Chat and Power Mode

- Open up to four conversations in Power Mode side by side, stacked, or in a grid, then return to the saved layout.
- Preview local images in the desktop chat pane.
- Use one searchable model and agent selector across Chat, Tasks, and Persona forms.
- Configure a model and effort level for agent-backed personas when the selected agent advertises those options. Chat and persona selections use the same controls.
- Keep the current chat position while a response streams instead of jumping to the top.
- Chat history is more compact, and disabled Power Mode conversations explain why they cannot be opened.

### Notifications and personalization

- Enable the optional notification inbox for chat, task, and workflow activity. Actionable Studio notifications appear in the top-right corner.
- In **Personalization → Notifications**, use **Open notification settings** on desktop to open the native system panel. Browser users can follow the manual site and browser permission steps. **Send test** now reports failures and unconfirmed delivery.
- Personalization opens **Appearance** by default; the separate **General** page has been removed.

### Upgrade notes

The v1.1.9 release includes database migrations for notifications, agent-backed persona settings, and task scheduling. Cosmo Studio applies the checked-in migration history when each runtime opens its database, so start the app normally after upgrading from v1.1.8.

[Compare v1.1.8 with v1.1.9 on GitHub](https://github.com/cosmo-cp/cosmo-studio/compare/v1.1.8...v1.1.9)
