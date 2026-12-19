# Cosmo HTTP agent guide

Follow the [repository agent guide](../../AGENTS.md) for shared conventions.

## Where changes belong

- Use `src/index.ts` for NestJS startup, host and port configuration, database and MCP initialization, and interrupted task reconciliation. Use `src/AppModule.ts` for route registration, static renderer serving, and enterprise module wiring.
- Use `src/http-container.ts` for runtime bindings, including `NodeSecretStore` and `HttpFolderPickerService`. The `@ee/enterprise-modules` build alias resolves to `src/ee-stub/` in the open-source build and to `src/ee/` when the private overlay is present.
- Keep the HTTP delivery code in `src/RpcController.ts`, `src/ChatHttpController.ts`, and `src/WorkflowRunHttpController.ts`. Put shared controllers and execution logic in [backend-common](../../packages/backend-common/) and domain logic and persistence in [core](../../packages/core/).

## HTTP contracts and security

- Preserve the SuperJSON RPC response envelope, `{ ok: true, result }` on success and `{ ok: false, error: { code, message } }` on failure. Validate the untrusted request envelope and controller argument tuples with Zod before dispatch.
- Define shared request/response methods with `@IpcHandler` and a Zod tuple in [backend-common controllers](../../packages/backend-common/controllers/). HTTP passes the validated arguments alone. Run `pnpm run generate-api` from the root to refresh `src/rpc-manifest.ts` and the generated clients after changing a contract.
- Use the generated RPC manifest for local Power Mode persistence.
- Keep chat and workflow streaming on their dedicated routes. Reuse the shared streaming services and preserve the existing event formats, disconnect handling, and cleanup.
- Keep the open-source runtime local and single-user by default. Preserve the `COSMO_HTTP_HOST` default of `127.0.0.1`, development-only CORS, and the exclusion of API routes from static renderer serving.

## Data and build

- The database lives under `COSMO_HTTP_DATA_DIR/database`. The data directory defaults to `.cosmo-http` relative to the service's working directory.
- `vite.config.mts` copies `packages/core/migrations/` into `.vite/http/migrations/core` and the static web export into `.vite/http/public`. The root HTTP build regenerates APIs and builds the HTTP renderer before bundling the service.
- Optionally copy `apps/cosmo-http/.env.example` to `apps/cosmo-http/.env` to configure the service. Workspace commands load that file.
- From the root, use `pnpm run dev:http` for the browser and API together and `pnpm --filter cosmo-http run dev:http` for the development API alone.
- Run `pnpm --filter cosmo-http test` from the root. Cover boundary validation, response envelopes and status codes, and stream lifecycle for changes in those paths. Verify startup and static asset changes with `pnpm run build:http` followed by `pnpm --filter cosmo-http run start`.

Keep notification events tied to backend decisions and settled attempts. Use the generated inbox API for both transports. Keep external copy generic and navigation separate from execution. See `docs/specs/notification-design.md` at the repository root.
