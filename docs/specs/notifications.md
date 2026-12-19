# Cosmo notifications

**Product requirements · Proposed for engineering review · 18 December 2026**

Build one durable in-app inbox with attention-aware alerts. When work needs a decision or reaches an outcome, alert the user unless they are already attending to that exact work. Open the relevant review or result in one click. Keep execution and authorization in the original feature.

## Problem and outcome

Someone starts a local model response, switches to another chat, then leaves Cosmo while an agent works. A permission request can block progress indefinitely. Checking every tab costs attention, and a completion alert for each tool step would make genuine requests easy to miss. The same problem occurs across concurrent tasks and workflow runs. Exposure is per unattended decision or outcome. Frequency, delay, and customer demand have yet to be measured.

The user should be able to leave, learn what needs attention, and resume safely without monitoring Cosmo. Administrators need to control disclosure, operators need to diagnose missed events, and enterprise buyers need isolation without a dependency on an external delivery service.

**Release decision.** Include chat, agents, Tasks and Workflows together behind a flag, respecting existing feature gates. A renderer-only toast is cheaper but loses background outcomes across reloads. A backend inbox plus live client alerts costs storage and reconciliation work and supports recovery. Defer closed-browser push, mobile, email, Slack, webhooks, custom sounds, escalation schedules and team subscriptions. Reconsider push if missed decisions occur mainly with all clients closed. No new execution, scheduling, approval or background-lifetime capability is implied.

## Evidence and boundaries

These are observations from the checked-out sources, not release claims.

- [Studio](../../README.md) supports local and external providers, Power Mode and experimental Tasks and Workflows. [Notification settings](../../apps/cosmo-web/src/app/%28main%29/personalization/notifications/page.tsx) are a placeholder.
- [MCP tool policy](../../packages/core/services/McpClientManager.ts) and [chat controls](../../apps/cosmo-web/src/components/messages.tsx) distinguish approval requests. [Chat streaming](../../packages/backend-common/services/ChatStreamingService.ts) orders finish after persistence on the normal path. A transport finish alone cannot determine the business outcome.
- [Task execution](../../packages/backend-common/services/TaskExecutionService.ts) can advance a linked task or record a handoff failure. [Workflow execution](../../packages/backend-common/services/WorkflowExecutionService.ts) distinguishes waiting, step events and run outcomes. Preserve [task review](chat-task-management.md) and [separate sequence start](chat-delegation.md).
- Cloud scope covers self-hosted multi-user deployments. Verify live delivery isolation independently of ordinary request transactions. Hosted billing and a new API entry point are outside this scope.

## What produces a notification

A source is the smallest navigable unit of work. A turn spans automatic continuations, tool calls and approval pauses. A run identifies one execution, even if its parent is reused. Assign each event to exactly one user-facing source. The table applies at default settings when unattended.

| Source or transition | Required behavior | Open destination |
| --- | --- | --- |
| Chat tool needs a decision, including MCP approval, or agent explicitly requests permission or required input | **Needs attention** once per pending request. Emit as soon as actionable. | Exact chat and request |
| Task proposal, edit or plan ready for explicit review in chat | **Review ready** once per review, replacing the same response's completion alert. Respect persona and feature permissions. | Original review form |
| Automatic tool, auto-grant, streamed text, reasoning, ordinary model question, intermediate finish, retry in progress | No separate alert. Never infer blocking from generated text. | — |
| Model response saved and turn settled, including local models and tool-only results | **Response ready** once per turn attempt when no pending decision or continuation remains. | Assistant message or result |
| User-invoked agent finishes, including ACP | **Agent finished** once. Suppress duplicate model finish, file summary and internal child events. | Agent outcome in its chat or run |
| Standalone task execution ends | **Task completed** or **Task failed** from final execution state. Manual status edits, drafts and saves are silent. | Task and execution outcome |
| Linked task sequence | Record each task result in the sequence detail. Alert once on final success, first blocking failure or failed handoff. Identify last completed and blocked task. | Sequence at relevant task |
| Workflow enters waiting_approval | **Approval needed** per visit, including repeated loop visits to the same node. | Run and active approval step |
| Workflow ends | **Workflow completed** or **Workflow failed** once per run. No normal step alerts. | Run outcome or failed step |
| Any nested task, tool or agent needs human input | Route through the owning run to the exact decision. Parent grouping never hides a blocker. | Owning review surface |
| Terminal error, timeout, exhausted retry, policy block or confirmed interruption | **Failed** or **Interrupted** once with safe recovery guidance in Cosmo. Partial output is never success. | Affected attempt |
| User stops own work | Clear pending requests silently. For external cancellation alert affected owner once as **Cancelled**. | Current run state |

A rejected permission closes that request. Follow the actual ensuing state, including continued work, without inventing a failure. Expiry closes the request and alerts only if work becomes terminal or requires a fresh decision. A review that can no longer be resumed shows “Review unavailable” with a route to the source. Never recreate transient drafts or approvals from notification data.

## Attention and delivery

Evaluate at event arrival and recheck immediately before displaying. Use the foreground window, document visibility, active route and active panel. A focused editor within the active chat counts. Merely having the route mounted, a sidebar selection, a background tab or a visible inactive Power Mode panel does not count.

| State | Default behavior |
| --- | --- |
| Foreground Cosmo, matching active chat or exact task/workflow run | Show inline status only. If scrolled away, provide a jump to the decision or result. No unread completion or system alert. |
| Same source but blocking overlay hides the content, another chat, another run of the same workflow, list, settings or inactive panel | One in-app toast with Open and an unread inbox item. |
| Cosmo blurred, hidden, minimized, locked or another application active | One generic system notification if enabled and available, plus unread inbox item. No duplicate toast on return. |
| No live client, suspended browser, offline Cloud connection or denied/unsupported system delivery | Retain eligible events from work that actually continued. Reconcile on resume with unread count and one summary. Never replay a burst of system alerts. |

- If the user leaves while a previously visible decision is still pending, alert once after two seconds away. Cancel if resolved or attended again in that interval. Never re-alert merely on subsequent focus changes. Completed work already seen stays silent.
- In Power Mode use the active panel, even when several chats are visible. A task created from chat belongs to its execution view once started. An embedded view counts only if it exposes the same result or actionable controls.
- Coordinate windows and tabs per installation or browser profile and account. Prefer the focused matching surface, then focused Cosmo, then one background presenter. Re-elect on closure. Never send both toast and system alert for one event on that client. Different devices may each alert until read state syncs. Studio desktop and HTTP have independent data stores.
- When presence is uncertain, preserve unread state. If foreground is known, use in-app delivery. Never infer attention from a stale session. Do not promise OS display under Focus, Do Not Disturb, browser throttling or process exit.
- Group more than three routine outcomes in ten seconds into a count linking to filtered inbox results. Show at most three individual alerts and one summary per window. Give decisions priority, group simultaneous requests for one source with a count and preserve each individual inbox entry. Never delay a decision behind a completion batch.

## User experience

Expose a keyboard-accessible bell and unread count in the main shell and Power Mode. The inbox lists unresolved decisions first, then newest outcomes, with time, source, state and Open. Include unread filtering, mark read, mark all read, empty, loading, offline and retry states. Use safe fallback labels for untitled items. Announce decisions promptly and routine results politely. Test screen readers, keyboard focus, narrow layouts and both themes. Toast arrival never steals focus.

Opening focuses or restores Cosmo, selects an existing matching panel if possible and reveals the exact item. If the layout is full, open the standard detail view without replacing panels or losing drafts. Preserve a return path. Revalidate session, permissions, feature gate and current state before displaying details. After sign-in continue only for the intended account. Deleted, disabled or inaccessible targets give a generic unavailable message and clear stale entries. A resolved request opens current status. Never approve, deny, start, retry, execute, open files or follow model-provided URLs from an alert.

Mark read when the target renders successfully in the foreground or by explicit command. Dismissing an OS alert or toast leaves it unread. Reading never resolves a decision. Keep unresolved decisions visible even when read. Resolve across clients on authoritative state change, withdraw outstanding notifications where supported and suppress stale clicks. An already attended decision may appear in the pending list without an unread badge.

**Personalization → Notifications** provides per-device system opt-in, permission status, test notification, recovery instructions and separate in-app and system switches by category (decisions, outcomes, failures) and feature. Default in-app alerts on. Offer system setup before the first background use and request permission only on explicit selection. Explain fallback when unavailable. No repeated prompts after denial. Muting affects interruptions only. Inbox and inline controls remain available. Cloud policy can disable system delivery and shorten retention. Show locked controls and the reason. Apply the most restrictive setting at delivery time.

Use generic external copy such as “Cosmo · Tool approval needed” or “Cosmo · Workflow finished”. No project, tenant, person, title, prompt, output, tool arguments, paths, provider errors or credentials on system surfaces. Resolve authorized display names inside Cosmo only.

## Shared engineering contract

1. **Publish authoritative transitions.** Studio owns the event vocabulary, durable inbox, preferences, attention rules, navigation and test fixtures. Feature owners supply a versioned source type, stable source and attempt IDs, request occurrence ID when applicable, monotonic revision, event kind, timestamp and typed destination references. Studio uses one inbox per local database without authentication. Cloud derives recipients on the server. Accept no arbitrary notification text, URLs, ownership fields or executable actions from tools or models.
2. **Recover safely.** Persist transitions with their business state or guarantee equivalent reconciliation. Cover failure paths with no saved assistant message. Keep notification delivery off the execution path. Never retry model calls or tools to repair delivery. Deduplicate within each inbox by source, attempt and logical transition or request occurrence. A transport retry reuses the key. An explicit new execution gets a new attempt even when the user message UUID is reused. Ignore stale revisions and terminal duplicates. A later terminal state supersedes pending requests. Reconcile gaps against current state before alerting.
3. **Deliver and synchronize.** Provide validated, paginated list, unread count, read, mark-all-through-cursor, preference and incremental update operations. Resume from a cursor or refresh a snapshot on a gap. Reconcile on startup, reconnect and wake. Prevent read state regression and exclude events arriving after mark-all. No historical completion backfill on upgrade. Surface still-valid pending decisions once. Retain outcomes and resolved records for 30 days by default, pending requests until resolved. Purge on source or account deletion. No copied conversation content.
4. **Respect runtime boundaries.** Keep common logic runtime independent. Use typed IPC and a narrow desktop adapter for Electron on Windows, macOS and Linux. Use the static renderer, validated HTTP APIs and browser capabilities for local HTTP and Cloud. Reuse the feedback host and app-level session registry. Local operation must work without internet or a cloud account. A disconnected stream is an unknown state until reconciled. If execution died, show confirmed interruption, never fabricated success.
5. **Extend consistently.** A new feature registers its source, recipient rule, lifecycle mapping, safe copy keys, parent grouping, permission check, destination resolver and contract tests. Unknown versions must not crash existing clients or expose data. Show a generic authorized inbox entry only if the recipient and safe destination can be verified. Otherwise suppress and count the incompatibility.

### Cloud extensions and release gates

Cloud owns tenant policy, identity, access revocation, audit and cross-replica delivery. Default outcomes to the initiating user or configured owner for unattended work. Route decisions only to explicitly authorized reviewers, defaulting to the owner if authorized. No organization-wide or administrator broadcast. If nobody is eligible, surface a routing error to the authorized owner and operator without granting access. First valid decision wins and invalidates peers' requests.

Enforce tenant and recipient isolation for storage, listing, counts, read mutations, subscriptions, replay and navigation. Reject unauthenticated access without local fallback. Verify job identity from trusted execution records. On logout, account switch or revocation, stop delivery, clear local state and withdraw alerts where possible. Never use shared caches across identities. Keep data within the deployment. Record policy changes and delivery failures with opaque IDs, never content. Operators need queue age, retry, drop and duplicate counters. Test pod replacement, concurrent workers, rolling upgrades and temporary database or delivery outages. Bound retries and recover from durable state without sticky sessions.

## Acceptance suite

Run the delivery matrix for every applicable source and outcome. Include deterministic event replay and foreground changes in automated tests.

| Given and action | Pass condition |
| --- | --- |
| Local model finishes offline in active chat A, then another turn finishes while B is active | First is inline only. Second creates one unread item and toast opening A at the correct response. |
| Minimize during a multi-tool turn, pause for approval, resume and finish | One decision alert, no premature success, then one final outcome if still away. Automatic tools remain silent. |
| Leave a pending approval, return within two seconds, then leave again | Only the sustained absence alerts. Resolve elsewhere before dispatch and no alert fires. |
| Two approvals in parallel, one denied, one accepted, duplicate finish frames | Each request is reachable once. Actual final state appears once. |
| Agent streams partial data then provider fails, retries or user stops | No success on partial output. Only exhausted failure alerts. Own stop stays silent. Explicit rerun can alert again. |
| Four Power Mode panels and duplicate browser tabs, switch focus during dispatch | Only the elected surface alerts according to final focus. Opening preserves layout and drafts. |
| Task chain succeeds, fails mid-chain or cannot start the next task | One accurate sequence outcome per scenario. No false chain success or implicit restart. |
| Workflow loops through approval twice, then fails or is externally cancelled | Two distinct actionable visits and one terminal event. A stale click cannot mutate the run. |
| Permission denied, OS delivery throws, browser sleeps or client restarts | Work continues where supported. Inbox recovers without duplicate notifications or permission prompts. |
| Twenty outcomes and one decision arrive together | All records accessible, routine alerts capped, decision immediately discoverable. |
| Delete source, disable feature, change account or revoke access before click | No detail leaked and no side effects. Counts converge. |
| Forge recipient, replay another tenant's cursor, race two reviewers or replace a pod | No cross-user access, one valid resolution, no lost committed outcome. |
| Add a fixture feature, send unknown event, disable notification flag | Registered source follows the matrix without new channel logic. Unknown data fails safely. Existing execution and inline controls remain usable. |

Require Electron Playwright coverage with an offline model fixture, HTTP multi-tab tests, native smoke tests on all three OS families, browser permission tests and Cloud isolation tests before enabling each runtime.

## Rollout and measurement

First validate stable attempt IDs, approval lifecycle, task history destinations and reconnect behavior in both transports. Where an exact historical result is unavailable, add a stable outcome reference before enabling that producer. Pilot internally with synthetic events, then opt-in Studio users and one consenting Cloud deployment. Enable broadly per runtime only after the matrix passes. Roll back alert delivery independently of execution and retain inbox recovery. Any unauthorized disclosure or execution caused by a click blocks rollout.

Baselines are unknown. Collect a two-week baseline with consenting participants, then compare two pilot weeks split by runtime and source. Measure median and p90 time from unattended decision to review and outcome to first view, plus the share still unopened after 24 hours. Include unviewed events in the denominator. Set improvement targets after baseline review. Track mute rates and false interruptions as guardrails.

Proposed engineering targets for connected, awake clients are p95 under two seconds from committed event to presentation attempt, zero duplicate interruptions per event per client in the acceptance suite, and complete recovery of retained eligible events after reconnect. Measure provider-independent delivery separately from OS display. Use local diagnostics by default in Studio and deployment-local aggregates in Cloud. No new remote telemetry without consent.

**Decisions to confirm in pilot.** Validate the active-panel rule with Power Mode users and the sequence summary with task users. Revisit visible inactive panels if alerts routinely interrupt people watching both chats. Revisit sequence granularity if users miss intermediate results. Confirm Cloud retention and reviewer policy with each pilot administrator before enablement.
