# Cosmo Desktop

This workspace turns Cosmo Studio into a native desktop application. It owns the app window, startup and shutdown, integration with the operating system, and the Electron Forge configuration used to package it.

## Architecture

```mermaid
flowchart LR
    UI["Cosmo Web in BrowserWindow"] --> Bridge["Preload bridge (window.api)"]
    Bridge <-->|Electron IPC| Main["Electron main process"]
    Main --> Shared["Shared backend controllers and services"]
    Shared --> Core["Core domain and local database"]
    Main --> OS["OS services and native dialogs"]
```

The main process initializes the local database and provides OS capabilities such as folder picking and credential storage. The preload bridge gives the isolated renderer a limited API for requests and stream events. The same shared backend and domain services also power the [HTTP runtime](../cosmo-http/).

In development, Electron loads [Cosmo Web](../cosmo-web/) from the Next.js development server. The packaged app ships the static renderer and loads it through Electron's `app://bundle` protocol. Desktop data lives in Electron's per-user application directory.

Click a `file://` link in chat to preview a UTF-8 text file or image (PNG, APNG, JPEG, GIF, WebP, AVIF, BMP, ICO or SVG) of up to 50 MB. The read-only pane opens beside chat and provides scrolling, zoom, and an in-app full-screen view. Links in a saved turn use the workspace selected for that turn, even after the chat switches workspaces. Cosmo asks for confirmation for files outside that workspace or when its original directory is no longer registered. Messages saved before workspace snapshots were added use the chat's current workspace.

Unified patches open with old and new source line numbers, highlighted changes, and a picker for changed files. Use **Raw** to view the original patch with its own line numbers. Links with a line fragment open at that line in Raw view.

Select a filename in **Files changed** to view the saved diff from that agent turn. Deleted files can open in the diff viewer when a text patch was captured.

In full-screen preview, **Workspace** and **Git changes** follow the workspace associated with the preview. The tree expands to highlight the selected file when it is present. Select a file in either sidebar to continue browsing that workspace, including its current staged, unstaged, and untracked changes.

## Run and package

From the repository root, after installing the workspace dependencies, copy the example configuration and start the desktop development environment:

```sh
cp apps/cosmo-desktop/.env.example apps/cosmo-desktop/.env
pnpm run dev:electron
```

Electron loads `apps/cosmo-desktop/.env` when started through the workspace commands. `DATABASE_NAME` names the development database directory under Electron’s user data directory. Existing environment variables take precedence over values in the file.

Configure model provider API keys in the app’s provider settings.

To build the static renderer and package the desktop app with Forge, run `pnpm run package` from the repository root. The package includes the shared [Core migrations](../../packages/core/migrations/) for database upgrades on startup.

Linux RPM distributables in CI are built on Ubuntu 24.04. The default RPM maker template is incompatible with newer RPM build directory layouts; revisit the runner pin when the upstream installer fixes that issue. Local `pnpm run make` requires a compatible RPM environment as well.

## Power Mode smoke test

The generated preload RPC client reads and saves the layout in the active Electron database.

Start the Electron renderer with `pnpm --filter cosmo-web run dev:electron`. Start Forge with a fresh, isolated database named `cosmo-power-mode-smoke` (use a new name on subsequent runs) and pass `--remote-debugging-port=9338` to Electron, for example:

```sh
pnpm exec cross-env DATABASE_NAME=cosmo-power-mode-smoke pnpm --filter cosmo-desktop run start -- --remote-debugging-port=9338
```

Run `pnpm --filter cosmo-desktop run test:e2e:power-mode` from the repository root. Set `COSMO_TEST_SCREENSHOT` to save a screenshot. The smoke test creates example chats in the isolated database and exercises selection, keyboard resizing, maximization, exit and restoration.

For the chat task smoke test, use a fresh database with the same Electron setup and run `node e2e/chat-task.mjs` from this workspace. The test adds an offline model fixture, checks cancellation and confirms one task.

With Tasks enabled and full tool access, select a workspace in chat to list and inspect its registered tasks. Review title edits, instruction changes, comments or closure inline. Running and closed tasks are read-only. Reviews expire after ten minutes.

Use the isolated manage-tasks Electron fixture to verify sequential execution.

## Experimental notifications

Enable Notifications under Experimental. Use Personalization → Notifications to opt into system alerts on each device. The local inbox stores event references for chat, agent, task and workflow activity. A running renderer checks for updates. System delivery depends on browser or OS permissions.

With a fresh isolated Electron database and the renderer and debugging port described above, run `node apps/cosmo-desktop/e2e/task-views.mjs` from the root to check task scrolling and keyboard selection. Set `COSMO_TASK_SCREENSHOTS` to an external directory to capture the board and calendar.

In Personalization → Notifications, choose **Open notification settings** on desktop and allow alerts for Cosmo Studio. If the panel is unavailable, open Notifications manually. In a browser, allow both site and browser notifications. Return to Studio and send a test.

## Workspace Memory

`ElectronWorkspaceMemoryExportSink` writes revision-pinned Markdown exports through the native save dialog without mutating workspace memory or project files when cancelled or interrupted. Review handles and turn approvals are scoped to each Electron `webContents.id`.
