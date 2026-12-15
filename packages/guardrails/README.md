# Guardrails

Guardrails is Cosmo Studio’s in-process text screening engine. It checks chat text for common prompt injection attempts, requests to reveal hidden instructions, personal information, and credentials. App settings control which checks run and whether detected personal information or credentials are blocked or redacted.

## How it works

```mermaid
flowchart LR
    Chat["Shared chat backend"] --> Policy["Guardrail settings and enforcement in Core"]
    Policy --> Engine["Guardrails engine"]
    Engine --> Checks["Configured checks"]
    Checks --> Findings["Findings and screened text"]
    Findings --> Policy
```

The engine evaluates messages by role using pattern matching and text similarity. It runs checks in sequence, passing redacted text to subsequent checks. It returns findings and screened text to [Core](../core/README.md), which applies the configured policy to chat input and model text output.

## Long-prompt performance

The [chat streaming service](../backend-common/services/ChatStreamingService.ts) awaits guardrail screening before calling the model or agent. Previously, heuristic screening compared every keyword phrase with every span of the same word count in the prompt. It recalculated character bigram similarity for every pair. This ran synchronously on Electron’s main thread and could freeze the desktop app after Send.

[The heuristic scorer](tactics/heuristic.ts) now indexes word positions once per prompt. It uses those positions and an upper bound on the similarity score to skip spans that cannot reach the configured threshold or beat the best match already found. At low thresholds, it still considers matches based on character bigrams alone. Both the [prompt injection guard](guards/injection.ts) and the [prompt leakage guard](guards/leakage.ts) await the scorer, which yields periodically so Electron and the HTTP server can handle other events during long scans.

The [regression tests](__tests__/guardrails.test.ts) cover a benign long prompt, a violation at the end of a long prompt, low-threshold matching, and yielding during a scan. In a local reproduction, one 12,489-character prompt took about 47 seconds to scan before the change. The updated Electron smoke test scanned two prompts of that size in 435 ms total while continuing to service timers.

```sh
pnpm --filter guardrails test
pnpm --filter guardrails test:coverage
```

For rule placement, integration points, and test commands, see the [Guardrails development guide](AGENTS.md).

Core also [caches evaluations](../core/README.md#guardrail-evaluation-cache) so unchanged chat history can reuse results across turns.
