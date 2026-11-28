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

For rule placement, integration points, and test commands, see the [Guardrails development guide](AGENTS.md).
