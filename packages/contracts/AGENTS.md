# `contracts` agent guide

Read the [repository guide](../../AGENTS.md) and the [shared package guide](../AGENTS.override.md). This workspace defines the browser-safe API surface that both transports present to the renderer.

## Sources and outputs

| Path | Ownership |
| --- | --- |
| `api.ts` | Generated `CosmoApi` interface, API type exports, and assembled `httpApi` client. |
| `desktop-api.ts` | Handwritten contracts and IPC channels for desktop file previews, workspace browsing, and native file opening. |
| `contracts/*.ts` | Generated interfaces for feature API groups and streaming. |
| `http-api/<group>.ts` | Generated HTTP RPC clients, including streaming stubs that match the API shape. |
| `http-api/common.ts` | Handwritten shared HTTP client for RPC URLs, SuperJSON envelopes, and errors. |
| `../../apps/cosmo-desktop/preload/api/*.ts`, `../../apps/cosmo-desktop/preload/rpc-api.ts` | Generated Electron client wrappers and the assembled client exposed by preload. |
| `../../apps/cosmo-http/src/rpc-manifest.ts` | Generated controller manifest consumed by the HTTP container. |

## Making changes

Image preview chunks carry an ArrayBuffer and MIME type. Desktop preview, tree, and Git requests can carry a message ID scoped to the owning chat. Return file paths relative to the resolved workspace for tree selection.

1. Edit the handler, signature, or Zod tuple in [backend-common](../backend-common/AGENTS.md). Change shared domain DTOs in [core](../core/dto.ts). For a generation rule, edit [the generator](../../scripts/generate-api.ts) or [its generator library](../../scripts/generate-api-lib.ts).
2. Run `pnpm run generate-api` from the repository root and review all affected outputs. Apply generated changes at their source so regeneration reproduces them. Changes to `http-api/common.ts` are made directly and coordinated with [the HTTP RPC dispatcher](../../apps/cosmo-http/src/RpcController.ts).
3. Keep `contracts/api` browser-safe. Import backend DTOs with `import type` and keep Node and Electron runtime imports out of the package. Keep IPC capabilities in desktop preload and preserve the shared `CosmoApi` shape.
4. Route live chat streaming through `createChatTransport()` in the renderer. Keep HTTP stream delivery in the dedicated HTTP endpoints. Coordinate stream contract changes with [the renderer transport](../../apps/cosmo-web/src/chat-transport.ts) and the runtime adapters.

## Verification

Run `pnpm --filter contracts run lint` and `pnpm run typecheck` from the repository root. Exercise the contracts and preload clients with `pnpm --filter contracts run test` and `pnpm --filter cosmo-desktop exec vitest run preload/__tests__`. Add or update assertions for the changed API shape, argument forwarding, or wire format, and follow the repository verification workflow for code changes.

Keep chat task management scoped to the registered chat workspace. Tools can propose changes. Only an explicit confirmation may consume the server-held review ID. Preserve atomic version checks and keep execution separate.

Generate createPlan from TaskController. Keep execution on its separate RPC.

Keep notification settings window-scoped and argument-free. Only Electron selects the native panel. Preserve manual browser and desktop instructions.
