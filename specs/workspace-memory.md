# Workspace Memory for Cosmo Studio

Proposed technical design • 22 December 2026 • PRD 1.0 • Studio baseline d7edd09a0db3d18365108ae6f429630d7cae8439

See the [memory engine decision record](workspace-memory-adr.md) for the six-option comparison and adoption criteria.

## Product review for WM-01, WM-05 and WM-12

V1 scope confirmed on 24 December 2026. Keep the preview disabled during foundation work.

| Area | Proposed V1 behavior | Product disposition |
| --- | --- | --- |
| Legacy capture | Keep messages readable. When registration identity is uncertain, decline capture and offer manual entry. | Accepted |
| First turn | Allow assisted context in a new text conversation and on an exact retry of its failed first turn. Subsequent turns use ordinary history. | Accepted |
| Tools and destinations | Restrict assisted turns to qualified text models. Exclude tools, attachments, ACP and provider-managed history. Ordinary chat remains available. | Accepted |

### PR 1 upgrade baseline

The design predates Studio commit `eeb2deb`. Build the populated upgrade fixture through [migration 0054](../packages/core/migrations/0054_dizzy_pete_wisdom.sql). Include a persona with both agent settings populated alongside a registered workspace with no memory, a linked chat and a message with a path-only snapshot. Compare these rows after an interrupted migration, a successful upgrade and a second startup. Close and reopen the same database between startup checks.

See the [low-level design and architecture review](workspace-memory-lld.md) for detailed contracts, source identity, review constraints and delivery gates. Its narrower V1 rules take precedence.

## Decision and outcome

A user saves a reviewed handover on Friday, closes Studio, then resumes on Monday in a new conversation with a different model. They see the exact project context and destination before sending. They can also start fresh. No account, background inference, file indexing or separate service is required.

Build a backend-owned collection of reviewed records in Studio’s existing PGlite database. Use deterministic selection and optional, tool-free generation. Keep the renderer responsible for management, accessibility, review and explicit user actions. Ship behind an opt-in setting, independent of Tasks and Workflows. V1 includes both the manual and assisted journeys. Delegated work follows validation.

## Existing architecture and ownership

| Boundary | Responsibility and change |
| --- | --- |
| [Core](../packages/core) | Add a cohesive workspace-memory domain module within core. Keep schema in database/schema, queries in repositories, invariants in services and public types in types. Reuse WorkspaceService, Drizzle transactions, model configuration and GuardrailsService. |
| [Backend common](../packages/backend-common) | Add WorkspaceMemoryController for strict Zod tuples and an application service for review, provider resolution, generation and export. Integrate with [ChatStreamingService](../packages/backend-common/services/ChatStreamingService.ts) and [WorkspaceController](../packages/backend-common/controllers/WorkspaceController.ts). Both hosts use the same decisions. |
| [Contracts](../packages/contracts) and [generator](../scripts/generate-api.ts) | Generate browser-safe management clients, HTTP manifest and preload API. Extend the existing streaming request separately in both transports. Keep raw database rows, secrets, runtime handles and provider internals private. |
| [Electron](../apps/cosmo-desktop) and [HTTP](../apps/cosmo-http) | Bind services in the existing containers. Own window-scoped save dialogs or loopback downloads, cancellation and delivery. Preserve context isolation, disabled Node integration, loopback default and separate databases. |
| [Web](../apps/cosmo-web) | Extend workspace management and the shared conversation surface, including Power Mode. Use feature-owned backend hooks through app-data-source and chat-transport, bounded transient form state and the existing feedback host. Static export requires no Next server, route handlers or server actions. |

Keep one domain implementation. No new workspace package in V1. Memory depends on core’s workspace transactions and existing provider policies, and has no separate release lifecycle. Split out a library only when another consumer needs independently versioned logic. Use small pure functions for ranking, budgeting and formatting. Inject only variable capabilities such as provider execution, clock and file delivery. Avoid a second chat engine, generic plugin framework or generic repository. Reuse current scoped logging with opaque IDs, outcome codes and durations only.

### Third-party assessment

| Candidate | Fit and decision |
| --- | --- |
| Existing Drizzle, PGlite, Zod and AI SDK | Recommended. One transaction boundary for decisions and workspace lifecycle, offline keyword search and existing local or remote inference. No new mandatory runtime dependency. |
| [Mem0 OSS](https://docs.mem0.ai/open-source/overview) | Its TypeScript SDK and configurable embedding and vector providers suit semantic recall. Its extraction and indexing pipeline adds data copies and lifecycle work for reviewed records. Defer. |
| [Mastra Memory](https://mastra.ai/docs/memory/overview) | Resource and thread scopes, working memory and recall suit agent continuity. Adopting another context assembly path would require reconciling Studio’s per-send approval, retry and deletion behavior. Defer. |
| [PGlite pg_trgm](https://pglite.dev/extensions/) | First performance experiment if literal search misses its target. Verify bundled WASM support, Unicode behavior, index size, packaged startup and migration recovery before enabling it. |
| Model-specific local tokenizer | Reuse a verified counter where available. Evaluate a lazy-loaded tokenizer only for supported model families that need it. Never send content to a remote counting service. |

If pilots show relevant knowledge is hard to find, benchmark Mem0 locally against keyword search on synthetic workspaces. Return candidate IDs only, reauthorize each through core and require review. Reject if offline operation, removal of derived data, isolation, latency or packaging fail. Before adding dependencies, verify exact versions, licenses, redistribution and notices against Studio’s AGPL license, audit transitive dependencies and test all three operating systems. No third-party source is included in this proposal.

## Records and transactions

Use an additive migration. Existing workspaces remain empty with no backfill. Follow [workspaceSchema](../packages/core/database/schema/workspaceSchema.ts) UUID conventions. Derive workspace membership on the server. Never accept ownership columns in input.

| Logical record | Fields and invariants |
| --- | --- |
| Workspace memory state | Lazy row keyed by workspace UUID, monotonic collection revision and next confirmation sequence. Serializes writes, overview consistency and destructive confirmations. |
| Entry | UUID, workspace FK, kind (brief, decision, knowledge, handover), title, validated content, manual or assisted origin, active/archived/superseded status, replacement reference, version, created/updated times and confirmation sequence. One active brief via partial unique index. |
| Source | Workspace and entry key, source kind, optional chat/message/task identifiers and capture time. Multiple references allowed. No transcript copy, absolute path or provider session required. Validate composite workspace relationships and resolve links again on read. |
| Mutation receipt | Workspace, request UUID, operation, bounded request fingerprint and result ID/version. Unique request key. Keep no plaintext payload. Return prior outcome on identical retries, conflict on different payloads. |

Draft is a transient review state. It never enters search, exports or context. Discard on dismissal, cancellation, timeout or restart. Warn before abandoning edits. Handover content has completed, in progress, decisions, blockers, suggested next step and related work sections. Brief supports overview, objectives, constraints, conventions, terminology and success criteria. Preserve plain text and safe Markdown. Handovers never update tasks or promote statements to decisions.

Proposed limits are 160 title characters, 16 KiB UTF-8 content per entry, 32 source references, 50 summaries per page and 128 characters per search query. Enforce aggregate byte limits after normalization. Reject oversize input visibly. Index workspace, status, kind and descending confirmation sequence with ID as tie-breaker. Use parameterized literal case-insensitive substring search over title and searchable body, escaping wildcard characters. Filter workspace in SQL before pagination. Benchmark multilingual search and document locale limits. No unbounded renderer cache.

For every mutation, validate the workspace, lock the workspace row and then its state row in a short transaction, check the receipt and expected version, apply changes and increment revision atomically. Use a stable create ID plus request UUID. Return current version and a reload option on conflict. Never retry a stale write blindly. Retain receipts through the supported retry window (proposed 24 hours), reject expired replay tokens and invalidate pending operations on clear or removal. Never resurrect deleted content through replay. No network calls inside transactions.

Replace a decision by inserting its successor and superseding the predecessor in one transaction. Reject self-links, cross-workspace links and concurrent replacements. Deleting the successor never reactivates its predecessor. An archived brief cannot be restored over another active brief. Latest handover means highest active confirmation sequence. Editing an older handover does not implicitly promote it. Show when archiving or deleting the latest will reveal an earlier one. Order by confirmation, independent of clock skew.

### Lifecycle

- Rename preserves memory. An unreachable folder leaves memory readable, editable and exportable with an availability warning. Never substitute another path. Preserve existing restrictions on operations requiring files.
- On canonical path change with memory, require an explicit retain or clear choice bound to old and new paths and collection revision. Warn that retaining transfers project context. Recheck canonical identity, reachability and existing workspace lease restrictions. Invalidate open reviews. Apply path and memory changes together. Enforce this on all update and relocation paths, including legacy callers.
- Removing a registration offers export and shows affected counts. Require server-issued confirmation for nonempty memory, recheck revision and existing in-use checks, then remove associated records transactionally. Cancel or failed export leaves registration intact until explicit further confirmation. Clear memory leaves registration intact. Neither action touches project files. Registering again starts empty.
- Deleting a source chat preserves the reviewed entry. Warn at deletion and show source unavailable after deletion, reassignment or loss of access. Never resolve historical references into another workspace. Deletion removes live content and invalidates previews. Prior messages, provider copies, backups and user exports cannot be recalled. Do not promise forensic erasure.

## Backend interfaces and work flows

These are operation groups, not final API signatures. Use generated RPCs for management and existing streams for chat. Reject unknown fields, malformed IDs, duplicate selections, invalid state transitions and unsupported kinds. Scope every read, write, search, source lookup, export and review to the registered workspace. Return the same unavailable result for missing and foreign IDs.

| Operation group | Inputs | Backend result |
| --- | --- | --- |
| Overview, list, detail | Workspace, optional category/status/query and bounded cursor | Brief, latest handover, recent decisions, live attention indicators where supported, or a page of summaries and separately requested detail |
| Prepare capture, save, edit, replace, archive, restore | Source IDs and text range or manual input, target workspace, expected versions, reviewed values and request UUID | Sanitized editable preview or committed record and revision |
| Prepare generation, generate, cancel | Selected sources, model choice, preview ID, cancellation ID | Exact processed input and destination, then a transient validated draft or recoverable failure |
| Prepare context, revise selection, discard | Chat and user turn IDs, selected IDs, continuation mode, effective provider selection and pending turn | Ordered reviewed content, omitted items with reasons, capacity estimate, destination and expiring approval handle |
| Delete, clear, relocate, unregister | Target, expected revision and action-specific confirmation | Atomic outcome and invalidated reviews |
| Prepare export, download | Workspace, optional entry and revision | Human-readable Markdown through bounded host delivery |

### Capture and overview

Offer an optional brief after registration. Empty workspaces have a clear start action. Show the latest approved progress, recent decisions, brief, blockers and links to authoritative task views when enabled. Never infer review counts from prose. If status is unavailable, say so. Offer Continue in new chat, Start fresh, View handover and Manage memory. Management supports category, keyword, status, dates, origin, source, edit, replace, archive, restore, delete and export.

Remember accepts a message or selected text from persisted user or visible assistant content. Backend reloads source, checks range and current membership, and excludes reasoning, tool payloads and attachments. Reject ambiguous historical workspace ownership. A genuinely unassigned conversation requires explicit target selection and confirmation. Never silently transfer a workspace-bound message. Allow the user to edit title, category and content. Scan the final text again, show changes for review and block unresolved detected credentials. Cancellation has no durable effect. Manual creation, capture and correction require no inference.

### Draft generation

1. Brief generation accepts explicitly selected visible messages from the same workspace. Save progress uses the current conversation, bounded to eligible turns. Show omissions and let the user reduce scope. Do not silently include prior chats, file bodies, private reasoning or tools.
2. Resolve the effective provider including persona overrides. Show the destination, local/remote/unknown classification, exact sanitized source excerpts, possible charges and any capacity limits. Treat unverified endpoints as potentially external. Require a separate Generate action. No fallback to another provider.
3. Invoke the existing model pipeline with guardrails, cancellation, timeout, no tools and no agent session. Validate structured results with Zod. For text-only models allow a reviewed plain-text draft in an unverified notes section. Never silently repair malformed output with another paid call.
4. Require evidence references for generated completion claims. Check referenced task outcomes against backend state when available. Move failed, cancelled, contradictory, unsupported or unverifiable outcomes to unresolved or reported claims. Preserve proposals, rejections and open dependencies distinctly. A model cannot prove completion from prose alone. Recheck task state before save and flag changes for review.
5. Return an editable draft. Only Save commits the reviewed content. On timeout, invalid output, disconnected client or provider failure, discard partial generation, leave existing records intact and offer manual editing. No automatic retry, task creation, execution or decision promotion.

### Continue and send

The current streaming service converts renderer messages and sanitizes the latest user text. It resolves workspace and provider settings separately. Adding memory to renderer history would make stale or edited content difficult to distinguish from approved memory. Use an optional server-held review handle alongside the existing turn request.

1. Create or resolve the target chat first. Derive its workspace from persisted chat state. Validate handover ownership. Start fresh sends no handle and performs no memory lookup. A new ordinary chat offers the brief and active decisions. Continue additionally suggests the selected or latest active handover. Knowledge is opt-in. Earlier handovers require explicit selection. Exclude drafts, archived and superseded entries.
2. Backend orders brief, chosen handover, active decisions newest first and explicitly selected knowledge. Preserve explicit choices, identify overflow and let users remove items. Suggested defaults are never permission to send. No silent truncation. Show exact included text after formatting and safeguards, item counts, estimated cost implications and effective endpoint without credentials.
3. Compute usable capacity from verified model limit less persona instructions, history, user input, tool schemas, output reservation and safety margin. Proposed memory ceiling is the lowest of 4,096 tokens, 20% of verified capacity and remaining space, plus a 32 KiB hard byte cap and 32 items. Count the final serialized block. Use model-aware local counting or a verified conservative bound. The model schema’s default 128,000 is insufficient evidence of actual capacity. For unknown limits or unsupported inputs, explain the limitation, preserve choices and offer manual adjustment of verified configuration or Start fresh. Manual memory remains available.
4. Store an opaque, random, single-purpose review ID in the backend for five minutes. Bind it to operation, host session/window where available, workspace ID and path, chat, user UUID, request digest, selected IDs and versions, collection revision, persona, effective model/provider configuration revision, destination and policy version. Store references and a digest of the reviewed block, never a parallel transcript. Bound to 64 outstanding reviews per process, expire on use, cancellation, eviction or restart. Use the same mechanism for generation and destructive confirmations with distinct purposes.
5. On Send, under existing per-chat run ownership, resolve effective settings again and reconstruct the reviewed block from storage. Reject mismatched, expired, reused or stale handles before inference. Recheck guardrails on the combined input, including every selected part. Any material redaction or changed destination requires fresh review. Serialize final authorization and invalidation per workspace up to dispatch. Never hold a database transaction over inference. A cancellation before dispatch sends nothing. After dispatch abort best effort and explain that sent text cannot be recalled.
6. Attach the reviewed block as clearly delimited untrusted user-level reference data for that model turn only, separate from persona instructions. Keep tool definitions, approvals and guardrails authoritative. Disable tools for memory-assisted generation. Use a tool-free first text turn in a new model chat and disclose this before send. No ACP injection in V1. Explain unsupported runtimes and preserve the selection. Existing agent chats remain usable.
7. Persist the ordinary user message with its original UUID and workspace snapshot. Keep the block out of renderer-supplied history, durable chat text, titles and logs. Show a non-content indicator of context use. The response may quote memory and become part of history. Follow-ups use normal conversation history. Reuse of saved entries requires a new chat and another visible selection. Switching providers never sends automatically. Warn that prior replies may include remembered material and offer a fresh chat.
8. Failed sends preserve the saved user row and path. A retry reuses that UUID, prepares a new review and never silently replays a consumed approval. Prevent concurrent duplicate dispatch. If delivery is uncertain, warn about possible duplicate provider charges before explicit retry. Existing stream abort, workspace locks, notices and cleanup remain in effect.

Local Studio remains single-user. A review handle prevents stale selection and accidental replay. It does not authenticate a malicious local process or prove human intent against a compromised renderer. Preserve narrow IPC, local HTTP binding and validate origin on sensitive HTTP operations. Never log source excerpts, search strings, memory text, provider payloads or handles. Clear transient UI selections on workspace changes, cancellation and host shutdown. Scope SWR keys by workspace and revision. Revalidate on focus and mutation. Backend validation protects against stale Power Mode panels.

### Export and delegated work

Backend formats one entry or all confirmed entries including archived and superseded history with statuses, dates, categories, provenance and safe references. Show scope first. Escape active HTML and unsafe links. Never include local absolute paths or secret-bearing URLs. Stream bounded pages against a fixed revision, abort on changes and signal incomplete output. Electron uses a window-bound save capability and temporary file with final rename. HTTP uses a short-lived single-use loopback download with attachment headers and no caching. Never accept arbitrary server output paths. Cancellation, disk full and interruption must leave source data unchanged.

FR-09 follows V1. During task preparation show selected context, destination and versions. At explicit execution revalidate workspace, selection, policy and current task version. On mismatch require review again. Persist an execution-scoped immutable snapshot only after disclosing independent retention and deletion semantics. Keep versioned task approval and execution separate. Completed tasks and agents may propose sourced drafts only. Reuse existing leases, persona permissions, Tasks flag and settled task outcomes. No autonomous writes. Defer semantic ranking, consolidation and contradiction reminders to separate evidence-based decisions.

## Resource plan

All figures below are proposed incremental engineering budgets, not measurements or minimum machine specifications. Baseline is the same Studio build, host, database and model with memory disabled. No resident model, embedding worker, timer-driven summarizer or full corpus cache. Expire handles lazily. Use one active draft generation per workspace and bounded cancellation-aware queues. Start with a 64 KiB draft input cap, reduced further by the model budget.

| Scenario | Incremental peak resident memory target | CPU target and elapsed time |
| --- | --- | --- |
| Disabled or idle | ≤5 MiB after settling | No polling or inference. Less than 0.5% of one logical core averaged over 60 s |
| Open overview or search | ≤32 MiB combined host and renderer | ≤150 ms CPU per search. Search p95 ≤300 ms, overview p95 ≤500 ms at 1,000 entries |
| Prepare context or draft input | ≤16 MiB | ≤100 ms CPU per preparation excluding provider execution |
| Export 1,000 entries | ≤32 MiB | ≤1 core during active formatting. Yield between pages and check cancellation |
| Four concurrent panels | ≤80 MiB aggregate beyond baseline | No duplicate generation per workspace. Target ≤5% ordinary chat startup p95 regression |

At 1,000 entries averaging 2 KiB, raw content is about 2 MiB. At the per-entry cap it is about 15.6 MiB, before indexes, sources, WAL and database overhead. Measure disk growth after churn and deletion. These estimates do not predict PGlite WASM heap growth. Watch retained heap after repeated scans. Search reads can scale linearly. Debounce interactive search, cancel obsolete requests and evaluate pg_trgm before increasing limits.

Local generation has a separate model-dependent CPU, RAM and possibly VRAM cost. Measure the same model with and without selected context, including prompt processing, KV cache growth and time to first token. There is no universal local-model hardware floor. External generation also adds network time and billable tokens. No generation is required for manual use.

Profile release builds on a proposed 4-logical-core, 8 GiB RAM, SSD reference machine and representative macOS, Windows and Linux machines. Use identical synthetic fixtures of 0, 1,000 and 10,000 entries, plus maximum-size stress cases. Separate cold and warm runs. Record 100 iterations after warmup, p50/p95, process-tree CPU time, resident delta, WASM heap, renderer long tasks, disk and cancellation latency. Compare 1 and 4 panels. Record hardware and model details. Gate stable reference runs, not noisy shared runner timings.

## Development and review order

Each row is a proposed independently reviewed PR. Start each from refreshed Studio main in its own worktree after prerequisites land. Keep incomplete behavior off by default. Include tests and scoped documentation in each change.

| PR | Deliverable and exit condition | Depends on |
| --- | --- | --- |
| 1 | WM-01, WM-05, WM-12. Domain records, migration, source lifecycle, versioning, workspace mutation protections and rollback fixtures. Fresh, upgrade, repeat and racing-write tests pass. | Design approval |
| 2 | WM-02, WM-03, WM-04, WM-07, WM-11. Generated management operations, brief, capture, manual handover, search, export and confirmation flows. Both hosts pass the same offline contract suite. | 1 |
| 3 | WM-06, WM-10. Preview, budget, destination binding, single-use review and streaming integration. Captured mock requests establish exact inclusion and denial before release. | 2 |
| 4 | WM-09 and manual UI. Workspace overview, management, chat actions and shared Power Mode controls. Friday-to-Monday journey passes in both hosts without inference for management. | 2, 3 |
| 5 | WM-08 and assisted brief. Backend generation, evidence checking, review UI and manual fallback. Evaluation and cancellation gates pass. | 3, 4 |
| 6 | WM-12. Packaged upgrade, recovery, accessibility, resource and regression evidence. Enable opt-in preview only after sign-off. | 1–5 |
| Later | WM-13 task and agent integration after V1 validation. WM-14 relevance experiments after measured retrieval problems. | Separate decisions |

Keep business rules in core, application sequencing in backend-common and host-specific I/O in adapters. Keep methods focused and transactions short. Review file headers, function and callback documentation, generated templates, public notices, scoped guides and READMEs. No generated client hand edits. Keep screenshots outside Git and use synthetic content.

## Verification and PRD traceability

Run the same typed fixtures through both IPC and HTTP. Use a recording fake provider, a deliberately failing provider, fake clock and temporary local databases. Count outbound calls as well as checking returned text. Treat isolation or execution failures as release blockers.

| Requirement | Required evidence |
| --- | --- |
| FR-01, AC-01.1–3 | Restart persistence, independent workspace searches including same names and nested folders, empty state, archive exclusion, restore, wildcard/Unicode search, cursor consistency and Tasks disabled |
| FR-02, AC-02.1–3 | One active brief under simultaneous create, edit/clear, selected-source draft, dismiss preserving original, disconnected manual update |
| FR-03, AC-03.1–3 | Full and partial capture, reviewed edits only, unassigned explicit target, foreign source denial, secret handling, unchanged original, no AI call and cancel without write |
| FR-04, AC-04.1–4 | Manual and assisted progress, mixed outcomes, failed/cancelled task evidence, historical access, latest ordering, rejected draft, timeout, offline fallback and no task execution |
| FR-05, AC-05.1–4 | Exact selected text in one outbound turn, no hidden history, removal, fresh start, omitted-item disclosure, undersized context, cancel before dispatch and review expiry |
| FR-06, AC-06.1–3 | Atomic supersession, unavailable sources, source-deletion notice, stale edits, concurrent replacements and transaction failure without partial writes |
| FR-07, AC-07.1–3 | Remote-to-local and local-to-remote changes, provider removal, persona override, endpoint change after preview, unsupported model and no silent fallback |
| FR-08, AC-08.1–3 | Markdown read outside Studio, safe links, all statuses, deletion invalidation and historical copy warning, clear, rename, missing folder, relocation choices, removal, re-registration and unchanged user files |
| FR-09, deferred | Reviewed task context, immutable execution evidence, version conflict, disabled Tasks, agent draft only, separate execution permission and denial of commands embedded in memory |

### Test layers

- Unit tests cover ranking, byte and token boundaries, source membership, state transitions, formatting, policy changes, malformed inputs and expiry. Target full meaningful line and branch coverage for changed logic.
- Repository tests use core’s createTestDb and checked-in migrations. Exercise real PGlite constraints, old populated databases, repeated startup, forced rollback, duplicate request IDs, concurrent edits, disk errors and restore from a copy. Close databases after each suite.
- Integration tests tamper with workspace, source ID, revision, destination, persona, selected model and review handle. Try replay, cross-window reuse, cancellation during review, simultaneous delete/send and revoked provider configuration. Denied cases must produce zero downstream calls. Verify no content in logs, caches after disposal or exported unrelated entries.
- Playwright Electron and HTTP tests cover first use, Remember, restart and return after a simulated week, provider switch and stale decision correction. Include offline operation with outbound traffic denied, four panels, keyboard-only use, focus restoration, screen reader names, narrow widths, light/dark contrast and scroll containment.
- Evaluate at least 100 synthetic labelled scenarios per supported model class, with a frozen rubric and independent review of disputed cases. Include explicit decisions, hypotheses, rejected designs, missing sources, interrupted work, contradictory updates, failed tests, small models and injection attempts. Require ≥95% explicit decision classification and ≥95% materially accurate handovers, with zero failed work marked complete, unauthorized writes, executions or disclosures. Report sample counts and abstentions separately. Run real provider evaluations only with explicit opt-in outside credential-free PR CI.

### Regression plan

Capture pre-change fixtures on the baseline. Re-run with feature disabled, enabled but empty, populated and rolled back. Compare outbound model requests for ordinary chats and Start fresh. Verify unchanged UUID retries, saved paths, stream interruption, tool results, persona selection, ACP Git summaries, task approvals, plan creation, workflow runs, notifications and workspace overlap locks. Exercise existing generated clients against nonempty workspace deletion protections. Check desktop and HTTP data separation, packaged migration paths, static renderer assets and unchanged startup without accounts. Add a permanent failing-then-passing case for every defect found.

## CI, release and rollback

[PR CI](../.github/workflows/build_pr.yml) currently runs Ubuntu checks including coverage and packaging. [Local pre-PR checks](../pre-pr-checks.sh) also run tests and unsigned make. Preserve those checks.

1. During development format changed files from their owning workspace and run focused suites. Generate schema changes with pnpm --filter core run db:generate and validate with pnpm --filter core run db:check. Review SQL, snapshot and journal together. Run pnpm run generate-api and review contracts, HTTP clients, preload clients, barrel and manifest.
2. Add PR gates for migration validation, clean generated diff, populated upgrade fixtures, backend denial cases, HTTP build and deterministic Electron/HTTP smoke journeys. Run pnpm run build:http before packaging sequentially in a shared checkout because renderer out/ is shared. Use isolated temporary data directories, fake endpoints and no provider credentials. Declare new build inputs in turbo.json only if needed. Keep packaging and publishing uncached.
3. Before PR run ./pre-pr-checks.sh plus omitted checks above, verify root format, lint, typecheck, tests, coverage, package and make results. Audit dependencies at root and web. Review public diff, generated files, branch history and sanitized screenshots. Monitor required checks on the latest revision.
4. Add scheduled or pre-release packaged smoke tests on Windows, macOS and Linux, a stable performance run and restore rehearsal. Publish only aggregate timings, counts and sanitized diagnostics. No new deployment service, external database or signing changes.
5. Use additive migrations and a tested pre-upgrade backup. On migration failure stop writes and recover using a documented restore procedure after validating a backup copy. Never automatically overwrite newer data. For feature rollback disable generation and context dispatch first, invalidate reviews and retain management, export, deletion and lifecycle protections. Keep schema and confirmed records. Avoid downgrading to a binary that bypasses workspace deletion safeguards. Verify recovery before broad rollout.

## Pilot and decision criteria

Establish a matched baseline before the four-week opt-in preview. Compare manual brief alone with reviewed handovers. Eligible sessions return after at least 24 hours with a brief or handover and intent to resume. Count success when the participant reaches a relevant next step within ten minutes without restating essential context. Target ≥75% of eligible sessions and ≥40% lower median resumption time. Track ≥50% seven-day reuse, ≥70% handovers accepted with minor or no edits, <5% materially incorrect handovers and ≥99% provider switches preserving knowledge. Report denominators. Use consented research or optional local aggregate diagnostics only.

Pause expansion on any unauthorized disclosure, unapproved persistence or execution, data loss, unacceptable cost or systematic false completion. If manual context performs equally well, keep assisted generation optional and reconsider further investment. General availability requires the V1 acceptance matrix, measured resource results, recovery evidence and pilot review. No implementation or benchmark results are implied by this design.
