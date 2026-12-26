# Cosmo Web

Cosmo Web is the shared interface for Cosmo Studio. It brings chat, provider and workspace settings, and experimental tasks and workflows to the desktop app and the browser.

Power Mode uses the same shared chat view and layout API in Electron and the local HTTP renderer.

## Architecture

Next.js builds the interface into static assets. Electron loads the assets in its app window, and the HTTP service serves them to a browser. The interface uses the selected runtime for stored data, privileged actions, and streamed chat responses. Each runtime owns its local data and credentials.

```mermaid
flowchart LR
    UI[Shared Next.js interface]
    UI -->|Desktop preload bridge| Desktop[Electron desktop runtime]
    UI -->|HTTP requests and chat streams| HTTP[NestJS HTTP runtime]
    Desktop --> Backend[Shared backend and domain packages]
    HTTP --> Backend
```

Reusable components give both editions the same layout and controls. A shared cache handles backend data, while chat sessions let users move between views as a response streams. The chat composer offers a session-local reasoning effort control for supported models; an explicit selection overrides the persona setting for that request. The agent menu loads model and thought-level choices advertised by the selected agent’s ACP session and refreshes thought levels after a model change.

## Run locally

From the repository root, use `pnpm run dev` to open the Electron app or `pnpm run dev:http` to start the web interface and local HTTP service. For the HTTP flow, open `http://localhost:3000`. Packaged builds use the static export in `out/`.

- Desktop hosting and native capabilities are documented in [Cosmo Desktop](../cosmo-desktop/README.md).
- Browser hosting and the local API are documented in [Cosmo HTTP](../cosmo-http/README.md).

## Refresh provider logos

Run `pnpm --filter cosmo-web run download-provider-logos` from the repository root to download SVGs from models.dev into `public/providers/`. An optional output directory argument is resolved relative to the Cosmo Web workspace unless given as an absolute path.

## Chat tasks

Enable experimental Tasks and use an unrestricted chat. Ask a tool-capable model or HTTP MCP agent to create a task, or type `/task` followed by instructions. A bare command uses the latest message locally. Review the workspace, runtime and instructions before saving. Drafts are temporary. Confirming retries with the same request UUID creates one task and never starts execution.

With Tasks enabled and full tool access, select a workspace in chat to list and inspect its registered tasks. Review title edits, instruction changes, comments or closure inline. Running and closed tasks are read-only. Reviews expire after ten minutes.

Keep each assignment editable before saving. Recheck the saved chain before starting it.

## Experimental notifications

Enable Notifications under Experimental. Use Personalization → Notifications to opt into system alerts on each device. The local inbox stores event references for chat, agent, task and workflow activity. A running renderer checks for updates. System delivery depends on browser or OS permissions.

## Task views

List, Kanban and Calendar share search and status filters. Calendar shows local creation dates. Opening a task from Kanban or Calendar gives details the full workspace. Wide List layouts keep the list beside details. Select a task to review or run it and use Close view to return to the same view.

In Personalization → Notifications, choose **Open notification settings** on desktop and allow alerts for Cosmo Studio. If the panel is unavailable, open Notifications manually. In a browser, allow both site and browser notifications. Return to Studio and send a test.

## Live task output

While a task runs, choose **Show live output** in task details to follow new response text. Closing clears the view without stopping the task. Reopening starts fresh. Long views retain the latest text. The final task comment is saved as usual. The generated task API opens and drains an in-memory reader in TaskExecutionService. Disconnected readers expire after 30 seconds.

## Workspace Memory (Preview)

Enable **Workspace Memory (Preview)** under Experimental settings to show the **Memory** navigation item and `/workspace-memory` static page. Management, capture, AI-assisted drafts, and turn reviews use SWR backend hooks with workspace-scoped keys and monotonic stale-response guards. HTTP transport sends an ephemeral per-tab `x-cosmo-session` header on RPC, chat, and export redemption requests.
