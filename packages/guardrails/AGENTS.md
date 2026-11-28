# Guardrails development guide

This guide applies to the `guardrails` workspace. Follow the [repository guide](../../AGENTS.md) and the [shared package guide](../AGENTS.override.md).

## Engine and rules

- Keep rule factories and redaction helpers in `guards/`, matching and scoring primitives in `tactics/`, and orchestration in `engine.ts`. Export intended public APIs through `index.ts` and keep the engine independent of the AI SDK, Core, and both app runtimes.
- A `Guard` returns one result per input message in the same order. Keep its ID stable and preserve role filtering. The engine runs guards in configured order and passes each guard the text produced by the previous one.
- Preserve the distinction between a failed finding and a redaction. A blocking rule returns a failed finding. A redacting rule supplies a modified message for the engine to pass forward. Keep raw matches out of finding reasons and use synthetic test data for credentials and personal information.
- Extend the existing PII and secret registries for new text signatures. Ensure repeat evaluations behave consistently when using regular expressions with stateful flags. Keep pattern matching bounded on long input and test nearby benign text to catch false positives.

## Integration and verification

- Core's `services/GuardrailsService.ts` owns persisted settings and translates findings into app-level outcomes. Core's `services/GuardrailsMiddleware.ts` applies that policy during model calls and streams. When modifying the package API or policy modes, check those consumers and any affected configuration DTOs, controller schemas, and renderer settings.
- Add rule and engine tests under `__tests__/` for matching and non-matching inputs, role scope, and blocking versus redaction. When changing engine behavior, cover multiple messages, guard ordering, and disabled execution as applicable.
- Run `pnpm --filter guardrails test` and `pnpm --filter guardrails test:coverage` from the repository root. If app policy changes, also run the affected Core service and middleware tests.
