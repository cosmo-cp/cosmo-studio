# Core development guide

This guide applies to the `core` workspace. Follow the [repository guide](../../AGENTS.md) and the [shared package guide](../AGENTS.override.md).

## Where changes belong

- Put domain rules and provider integrations in `services/`. For provider changes, check `providerCatalog.ts` for renderer-facing metadata, `services/ModelProviderService.ts` for discovery and model construction, and `database/schema/modelProviderSchema.ts` for provider types. Keep the catalog usable in the browser.
- Put queries and transaction boundaries in `repositories/`, and schema definitions and relations in `database/schema/`. Export new schema modules from `database/schema/schema.ts` so Drizzle Kit and the runtime use the same schema.
- Keep shared inputs and views in `dto.ts`. Preserve serializable transport shapes and use separate public views for secret-bearing records. Provider views omit API keys, and ACP agent views expose environment variable names only. Use type-only imports where the renderer needs DTOs.
- Register new injectable services and repositories in `inversify.config.ts` with tokens from `types/types.ts`. Keep runtime dependencies behind `platform/` interfaces such as `SecretStore`. Use `getCoreLogger()` for diagnostics and keep credentials and sensitive prompt text out of logs.
- Keep ACP definitions, registry data, and installation here. ACP sessions, chat streaming, and task or workflow execution live in `backend-common`. Keep Core free of dependencies on app workspaces and `backend-common`.
- Streamable HTTP OAuth for Cosmo-managed MCP clients lives in `services/McpOAuthService.ts` and uses the MCP SDK and a loopback callback shared by both backends. Keep grants in the separate encrypted grant table and out of MCP server DTOs. Treat configured Authorization headers as explicit credentials.

## Database and API changes

- Preserve nullable `organizationId` and `userId` audit fields on core tables and omit them from client input DTOs. Follow the existing organization-scoped uniqueness pattern for tenant-owned names, including `nullsNotDistinct()` for local rows.
- Use transactions for related writes that must succeed together. For schema changes, run `pnpm --filter core run db:generate` and `pnpm --filter core run db:check` from the repository root. Include the resulting SQL and metadata under `packages/core/migrations/`. Leave applied migration history intact and exercise the upgrade of existing rows when a schema change rewrites data or tightens a constraint.
- Message workspace snapshots are written by the backend. A null snapshot or path-only snapshot identifies legacy messages with uncertain provenance, explicit nulls with a null path identify a turn without a linked workspace, and bound turns record `path`, `registrationId`, and `registrationEpoch`. Reuse a matching user message on retry without rewriting its workspace snapshot.
- Workspace Memory mutations serialize through the parent `Workspace` row lock, then `WorkspaceMemoryState`, then entries in ascending ID order. Keep the preview disabled (`WORKSPACE_MEMORY_PREVIEW_ENABLED = false`) during foundation work, always run the built-in secret detector on memory writes, and never store plaintext payloads in mutation receipts.
- For a transport-visible change, update the request schema and handler in `backend-common` as needed and run `pnpm run generate-api` from the root.

## Verification

- Run a targeted suite from the root with `pnpm --filter core test <file-or-pattern>`. Run the package suite and coverage with `pnpm --filter core test` and `pnpm --filter core test:coverage`.
- For repository tests that exercise queries or constraints, use `createTestDb()` in `test-utils/testDb.ts` and close the database after the test. It applies the checked-in migrations to in-memory PGlite.
- Cover domain edge cases and failed writes. Stub network and platform dependencies in service tests. Follow the repository-wide checks before landing code changes.
- Keep filesystem and path assertions portable across macOS, Windows, and Linux, including platform-specific permission behavior.

Keep chat task proposals subject to the Tasks flag and persona permissions. Only a reviewed submission may save a task. Preserve the draft request UUID across retries and keep execution separate.

Keep chat task management scoped to the registered chat workspace. Tools can propose changes. Only an explicit confirmation may consume the server-held review ID. Preserve atomic version checks and keep execution separate.

Insert all plan rows together and reject partial ID collisions.

Studio has one local user per database. Keep its inbox independent of authentication and tenant identity. Keep notification events tied to backend decisions and settled attempts. Use the generated inbox API for both transports. Keep external copy generic and navigation separate from execution.
