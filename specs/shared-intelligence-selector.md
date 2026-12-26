# Shared intelligence selector

Reuse `apps/cosmo-web/src/components/intelligence-selector.tsx` as the single model and ACP agent selection UI across Chat, Tasks (create, edit, and task plan review), and Persona forms.

## Goals and acceptance criteria

- Chat, Tasks, and Persona render the same `IntelligenceSelector` component, segmented trigger styling (`intelligenceSelectorGroupClass`), and searchable `<Popover>` + `<Command>` lists for both Model and Agent.
- Remove the divergent `<DropdownMenu>` Agent branch from `IntelligenceSelector`.
- Remove the duplicate standalone agent model, agent effort, and provider reasoning effort `<select>` controls from Persona and configure them inside `IntelligenceSelector`.
- Keep all existing behaviors intact:
  - Chat continues to support controlled popover state, `activeRuntime`, `onActivate`, `hideAgents`, chat-scoped ACP session discovery, model/effort sliders, and the adjacent Persona trigger in the same pill container via `embedded`.
  - Tasks (create, edit, and task plan) continues to select models or enabled agents without effort overrides, displays the resolved label, requires a valid execution target, and offers `Add provider` / `Add agent` empty states.
  - Persona continues to select models (`provider:model`) or agents (`agent:<id>`), configure optional provider `reasoningEffort` and agent `agentModel` / `agentThoughtLevel`, reset choices to defaults (`Provider default` / `Agent default`), display previously saved unavailable values, prompt for a discovery workspace when an agent lacks defaults, and offer `Add provider` / `Add agent` empty states.
- Generate unique HTML control IDs via `useId()` so multiple mounted selectors never collide.
- Centralize identifier parsing, formatting, and label/option resolution in `apps/cosmo-web/src/lib/intelligence.ts`.

## Ownership and architecture

- `apps/cosmo-web/src/lib/intelligence.ts` owns pure, browser-safe parsing (`provider:model`, `agent:<id>`), formatting, lookup, and reasoning-effort helpers.
- `apps/cosmo-web/src/components/intelligence-selector.tsx` owns the reusable segmented control, searchable `<Command>` popovers (`ModelCommandList`, `AgentCommandList`), effort slider (`EffortRangeControl`), model summary (`ModelSettingsPanel`), and agent options panel (`AgentOptionsPanel`).
- Feature callers (`multimodal-input.tsx`, `create-task-dialog.tsx`, `persona-list.tsx`) own data fetching, persistence, validation, and option discovery hooks (`useAcpThoughtOptionsQuery` vs `useAcpAgentOptionsQuery`).

## Failure cases and edge cases

- Empty providers or agents list shows actionable setup links only when `showAddProvider` / `showAddAgent` are enabled.
- Model IDs containing colons (e.g., `ollama:llama3.2:latest`) parse and resolve using the first colon as the provider separator.
- Disabled agents cannot be newly selected; a persona referencing a disabled agent displays an explanatory message inside the Agent popover.
- Agents without a default workspace render an optional caller-supplied `workspaceControl` inside the Agent popover and defer discovery until a workspace is selected.
- Saved persona `agentModel` or `agentThoughtLevel` values that are not yet loaded or no longer advertised remain visible (with `(unavailable)` once options load) and can be reset to `Agent default`.
- Loading and error states for agent model and effort discovery are surfaced independently inside the Agent popover.

## Verification, docs, and rollback

- Add unit tests for `src/lib/intelligence.ts` and expand `intelligence-selector.test.tsx`.
- Update `task-components.test.tsx` and `persona-list.test.tsx` to cover the unified popover controls, and keep `multimodal-input.test.tsx` passing.
- Run `./pre-pr-checks.sh` once after implementation and tests are complete.
- Update `apps/cosmo-web/AGENTS.md` to document the unified reuse across Chat, Tasks, and Persona.
- No database schema, RPC contract, or backend changes. Roll back by reverting the frontend files.
