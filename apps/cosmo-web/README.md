# Cosmo Web

Cosmo Web is the shared interface for Cosmo Studio. It brings chat, provider and workspace settings, and experimental tasks and workflows to the desktop app and the browser.

In the Create Task dialog, enable **Schedule start** to choose a one-time start in your local timezone. The task waits if the workspace is in use. If the desktop app or HTTP service was offline at the chosen time, the task becomes eligible when that runtime starts again.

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
