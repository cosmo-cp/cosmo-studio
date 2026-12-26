# Cosmo HTTP

This workspace runs Cosmo Studio as a local NestJS service. It lets people use the same interface as the desktop app in a browser while the service handles local data and runs backend features.

Power Mode is available from chat and saves its layout in the local HTTP database.

## Architecture

```mermaid
flowchart LR
    Browser["Cosmo Web in a browser"]
    HTTP["NestJS HTTP service"]
    Export["Static Cosmo Web export"]
    Shared["Shared backend controllers and services"]
    Core["Core domain and local database"]
    Browser <-->|HTTP requests and streams| HTTP
    Export -->|UI assets| HTTP
    HTTP --> Shared
    Shared --> Core
```

The HTTP service delivers the static UI, dispatches browser requests to shared backend controllers, and streams chat responses and workflow run events. It uses the same domain and persistence code as the [desktop runtime](../cosmo-desktop/) and keeps its own data directory, `.cosmo-http` by default. The default service address is `http://127.0.0.1:4000` for local, single-user use.

## Run locally

Optionally copy `apps/cosmo-http/.env.example` to `apps/cosmo-http/.env` and uncomment settings to override the defaults. The service loads this file when started through its workspace commands; existing environment variables take precedence. The default data directory is relative to the HTTP workspace when using these commands.

Run `pnpm run dev:http` from the repository root to start the renderer at `http://localhost:3000` and the API on port 4000.

To start only the development API, run `pnpm --filter cosmo-http run dev:http` from the root. The web development script points to port 4000, so changing `COSMO_HTTP_PORT` also requires updating the web development API URL.

To build and run both from the HTTP service, use these repository-root commands and open `http://127.0.0.1:4000`.

```sh
pnpm run build:http
pnpm --filter cosmo-http run start
```

The HTTP build includes the shared [Core migrations](../../packages/core/migrations/) for database upgrades on startup. Use `COSMO_HTTP_DATA_DIR` to choose where the service stores its local data.

## Experimental notifications

Enable Notifications under Experimental. Use Personalization → Notifications to opt into system alerts on each device. The local inbox stores event references for chat, agent, task and workflow activity. A running renderer checks for updates. System delivery depends on browser or OS permissions.

## Workspace Memory

`RpcController` and `ChatHttpController` enforce same-origin and host checks on Workspace Memory RPCs and memory-reviewed chat requests. Markdown exports are delivered through single-use `POST /api/workspace-memory/export/redeem` tokens scoped to the caller's `x-cosmo-session` header with `Content-Disposition: attachment` and `Cache-Control: no-store`.
