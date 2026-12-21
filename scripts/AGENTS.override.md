# `scripts/` — repository tooling guide

This file applies under `scripts/`. Follow the repository guide for shared conventions and checks.

## Ownership

- `generate-api.ts` registers shared controller constructors and source paths, then writes generated files. `generate-api-lib.ts` contains generation logic.
- The generator produces shared contracts and feature HTTP clients in `packages/contracts/`, desktop preload clients and barrel, and `apps/cosmo-http/src/rpc-manifest.ts`. `packages/contracts/http-api/common.ts` is handwritten; see the [contracts guide](../packages/contracts/AGENTS.md) for the output inventory.
- Keep workspace-specific tooling in its workspace; the provider logo downloader lives in `apps/cosmo-web/scripts/`. The scripts Biome configuration is `scripts/biome.json`; run Biome from this directory.

## Rules

- Make scripts deterministic and idempotent; document network dependencies and mock them in tests. Keep scripts focused and do not write outside the repository unless explicitly requested.
- Treat checked-in generated code as output: change the source or generator rather than hand-editing generated files.
- For a new shared controller, register its constructor and source path in `generate-api.ts` and its desktop binding as described in the [backend-common guide](../packages/backend-common/AGENTS.md). Run `pnpm run generate-api` from the root and review all affected outputs.
- Verify generator changes with the relevant contracts, preload, and runtime tests; follow the repository verification workflow for code changes.

Use a single-line JSDoc ending in `@public` immediately above an IPC handler to publish its description to generated request clients.
