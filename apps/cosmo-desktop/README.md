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
