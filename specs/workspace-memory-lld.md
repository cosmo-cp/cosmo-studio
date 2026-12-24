# Workspace Memory | Studio low-level design and architecture review

Proposed for review · 22 December 2026 · Studio origin/main d7edd09 · Design only

Read alongside the [V1 design, requirements matrix and pilot plan](workspace-memory.md). This document resolves implementation choices where that design leaves alternatives. All new names and limits below are proposals. No runtime behavior has changed.

See the [memory engine decision record](workspace-memory-adr.md) for the six-option comparison and adoption criteria.

## Architecture verdict

Proceed to a persistence and source-identity prototype after approval. Hold provider integration until the transport and model qualification gates below pass. The biggest risk is sending information from the wrong project or to a destination the user did not review. A successful database save alone tells us little about that risk.

| Finding in Studio | Failure scenario | Decision and required proof |
| --- | --- | --- |
| [Message snapshot](../packages/core/database/schema/chatSchema.ts) records a path. Chat membership can change. | Remove A, register B at the same path and capture an old message as B. | Add immutable registration identity to new message snapshots. Reject ambiguous legacy captures. Test path reuse, moved chats and retries. |
| [WorkspaceService](../packages/core/services/WorkspaceService.ts) delegates relocation to update and deletion to a separate repository call. | A legacy update bypasses the review dialog or races the first save. | Serialize through the existing workspace row, including when no memory row exists. Route all mutation paths through one transaction. Test both commit orders. |
| [ChatStreamingService](../packages/backend-common/services/ChatStreamingService.ts) builds tools and later augments them with task management. It also saves the user turn before streaming. | An empty MCP selection still permits actions. A stale review can leave a misleading saved turn. | Use a tool-free model branch before discovery and task setup. Validate before saving, then again at dispatch. Retain an already saved user row for explicit retry. |
| [GuardrailsService](../packages/core/services/GuardrailsService.ts) honors an enabled flag. | A disabled scanner permits detected credentials to become durable memory. | Always run the existing [secret detector](../packages/guardrails/index.ts) on memory operations in addition to configured policy. Fail closed on scanner errors. Detection cannot guarantee every secret is found. |
| [ChatSendMessageArgs](../packages/core/dto.ts) accepts UI messages and model settings. | A preview based only on entry IDs survives changes to the prompt, history or persona. | Preview and send use the same normalized turn builder. Compare the complete effective request and destination. Test mutations of each field individually. |
| Some providers may retry, redirect, store sessions or serialize hidden inputs. | One approval leads to multiple requests or unexpected recipients. | Qualify adapters individually. Reject unsupported destinations before preview approval. Record actual fake endpoint traffic, including auxiliary calls. |

**Scope decisions.** V1 supports manual memory in every registered workspace. Assisted turns support qualified text models, including at least one local and one external adapter before preview. No attachments, tools, ACP or provider-managed history on assisted turns. Existing chat stays available. Display limitations with a choice to preserve the selection or start fresh. Older messages with uncertain ownership remain readable. Users can write a manual entry. This reduces one-click capture coverage for existing users and needs product acceptance.

## Dependency decision

Use the current Drizzle transaction, PGlite, Zod, guardrails and AI SDK. Keep the domain in core and execution in backend-common. Neither framework below removes the need for atomic registration changes, reviewed revisions or a final provider check.

| Option | Useful capability | Cost to verify before adoption |
| --- | --- | --- |
| [Mem0 OSS](https://docs.mem0.ai/open-source/overview) | Embedded TypeScript library or separate server. Embedded mode is the plausible Studio candidate. | Demonstrate a fully local configuration, no unapproved extraction, isolated search and removal of all derived records. Measure startup, distribution size and index rebuilds. |
| [Mastra working memory](https://mastra.ai/docs/memory/working-memory) | Structured or text context scoped to a resource or thread. | Map a resource to a registration. Prevent independent writes and automatic context inclusion. Check whether disabling those paths leaves enough value to justify another runtime. |
| Studio records and literal search | Exact reviewed text, simple deletion and one migration history. | Linear scans may miss latency targets. Measure first. Evaluate a local trigram index before semantic retrieval. |

Revisit only if pilots show missed relevant items. Compare top-five recall on 100 labelled queries over synthetic multilingual projects, including misleading near-duplicates in other workspaces. Require at least ten percentage points over literal search, zero foreign or stale results, offline packaging on all three platforms and the same resource budgets. A derived index returns IDs only. Discard and rebuild it on inconsistency. License, notices, telemetry, dependency audit and deletion after crash are adoption gates. This is a documentation assessment. No SDK was installed or benchmarked.

## Ownership and file plan

Paths below are relative to each workspace. Keep one concrete implementation per responsibility. Use existing dependency injection for host and provider boundaries. Do not create a separate package, event bus or generic memory store.

| Workspace and proposed files | Responsibility and allowed dependencies |
| --- | --- |
| core/database/schema/workspaceMemorySchema.ts and chatSchema.ts | Constraints, relations and additive message provenance. Register with the existing schema exports. |
| core/types/workspace-memory.ts and dto.ts | Browser-safe records, result discriminants and optional stream review field. No database or platform imports. |
| core/repositories/WorkspaceMemoryRepository.ts | Scoped reads, ordered pages, conditional writes and receipts on the caller’s transaction. No model calls. |
| core/services/WorkspaceMemoryService.ts and WorkspaceService.ts | Domain transitions, source checks, validation and atomic registration changes. Share transaction helpers. Avoid reciprocal service injection. |
| core/services/workspace-memory/selection.ts and markdown.ts | Pure deterministic ordering, budget decisions and safe export formatting. Return omissions explicitly. |
| backend-common/controllers/WorkspaceMemoryController.ts | Strict argument tuples and transport-safe results. Delegate every decision. |
| backend-common/services/workspace-memory/ReviewRegistry.ts, MemoryApplicationService.ts and DraftService.ts | Expiring approvals, application sequencing, cancellation and evidence validation. One registry per host process. |
| backend-common/services/ChatStreamingService.ts and ModelTurnPreparation.ts | Extract effective model resolution and normalized text preparation for preview and send. Keep ordinary streaming and cleanup in one service. |
| contracts, scripts/generate-api.ts and both hosts | Generate management RPCs. Explicitly update stream schemas, preload, desktop bindings and HTTP endpoints. Host adapters supply trusted caller context and export sinks. |
| cosmo-web/src/features/workspace-memory/ and shared conversation controls | Feature hooks render backend summaries, edit forms and review dialogs through app-data-source and chat-transport. No local ranking, policy, token calculation or persistence. |

Keep the renderer statically exported. Preload exposes narrow methods only. Key SWR by workspace, filters and revision. Only cache visible management pages. Clear sensitive details, transient previews and form state on disposal. Ignore late responses for a different workspace. Preserve editable input through recoverable conflicts. Present counts, exclusions and changed destinations in accessible text.

## Storage contract

Use UUID identifiers, positive integer versions and database timestamps normalized to UTC ISO strings at the API. Use nonnegative safe integer counters with database checks. All fields are required unless marked optional. Scope every query by registration UUID even when entry IDs are unique.

| Table or extension | Columns and constraints |
| --- | --- |
| WorkspaceMemoryState | workspaceId PK and FK to Workspace, revision, nextSequence, epoch UUID. Lazy creation under workspace lock. Revision starts at zero. Rotate epoch on clear and path change. |
| WorkspaceMemoryEntry | workspaceId, id, kind, status, title, body JSONB, origin, version, sequence, createdAt, updatedAt, optional successorId. Composite PK (workspaceId,id), unique (workspaceId,sequence), partial unique workspaceId for active brief. FK to state with cascade. |
| WorkspaceMemorySource | workspaceId, entryId, ordinal 0–31, kind, optional chatId/messageId/taskId, capturedAt. Composite PK through ordinal. Composite entry FK with cascade. Validate allowed identifier combinations. Source IDs are soft references so source deletion preserves reviewed text. |
| WorkspaceMemoryReceipt | workspaceId, epoch, requestId, operation, requestDigest, optional resultId/resultVersion, resultRevision, expiresAt. PK (workspaceId,requestId), FK to state with cascade, expiry index. No content or approval tokens. |
| Message.workspaceSnapshot | Extend stored JSON with registrationId and registrationEpoch, both nullable. Missing keys mean unknown legacy provenance. Explicit nulls plus null path mean genuinely unassigned. Preserve original path and keys on retry. |

Use a stable registration epoch even before first capture. For a registration with no state, use its UUID as initial epoch. Persist state on any path change, including empty registrations. Existing snapshots require no backfill. On retain, approved entries remain available but old source links with a different epoch become unavailable. Clear also invalidates earlier capture links under this conservative policy. Revisit separate source and retry epochs if clearing should allow recapture.

Constrain kind to brief, knowledge, decision or handover. Status is active, archived or superseded. Only superseded decisions permit a successor. Use a same-workspace composite self-FK, prohibit self-reference, clear inbound links explicitly before deleting a successor and never reactivate predecessors. Index workspace/status/kind/sequence descending and workspace/sequence descending. Add reverse source lookup by chatId and messageId for deletion notices. One transaction deletes the full collection on clear and retains the rotated state. Registration removal cascades state only after domain checks.

Body variants are brief sections (overview, objectives, constraints, conventions, terminology, success), decision (statement, rationale), knowledge (text) and handover (completed, inProgress, decisions, blockers, nextStep, relatedWork, unverified). Each section is plain Markdown text. Require at least one substantive field and the primary statement or text for decisions or knowledge. Normalize line endings before review. Limit title to 160 Unicode scalar values and canonical body to 16 KiB UTF-8. Reject invalid Unicode, NUL, unexpected keys and overflows. Derive searchable values from section text, excluding field names and provenance. Escape literal search wildcards and bind parameters.

### State and transactions

~~~mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> Active: reviewed save
    Draft --> [*]: cancel or expire
    Active --> Active: conditional edit
    Active --> Archived: archive
    Archived --> Active: restore if valid
    Active --> Superseded: replace decision atomically
    Active --> [*]: confirmed delete
    Archived --> [*]: confirmed delete
    Superseded --> [*]: confirmed delete
~~~

Draft is transient. Edit preserves sequence, origin and source. Replacement allocates a fresh active decision and sequence. Superseded entries are read-only except deletion. Restoring an older handover keeps its original order. Latest means maximum active handover sequence. Show the resulting latest handover in the deletion preview.

1. Acquire existing applicable workspace execution protections before the short mutation gate. Never wait for a lease inside a transaction. Lock Workspace first, then state, then affected entries in ID order. All writers use that order. Recheck path, epoch, source membership and version under lock.
2. Issue a backend mutation ticket during preparation with request UUID, scope, epoch, operation and server expiry. Bind final reviewed fields by digest. Scope tickets to the host and expire after five minutes. Look up committed receipts before ticket consumption. An identical retry within 24 hours returns only prior outcome metadata, including after restart. Conflicting reuse fails. Missing receipt plus missing, expired or consumed ticket cannot authorize a new write.
3. Apply conditional mutation, increment revision once and insert receipt atomically. On rollback release the reservation for a valid retry. Purge expired receipts in bounded batches on writes. Clear removes old receipts and writes its own outcome in the new epoch. After unregister a repeated request returns unavailable. It can never affect a different registration.
4. Invalidate impacted reviews before releasing the gate. After a crash, transient tickets are gone. Reload committed state before offering a new operation. No provider, export or dialog work inside a transaction.

## Application contracts

All names below belong to the proposed WorkspaceMemory RPC group. Each method takes one strict object. The fields in parentheses are its complete allowed keys. A question mark marks an optional key. W means workspaceId, E means entryId, V means expectedVersion, R means expectedRevision. IDs are UUIDs except opaque review and download handles. Reject ownership fields, client-supplied origins, timestamps, destinations and statuses. Return a discriminated success value or a failure with code, retryable flag and optional currentRevision, field or omission reason. Never return internal exceptions.

| Method and request | Success value |
| --- | --- |
| overview(W) | revision, reachable, activeBrief summary or null, latestHandover summary or null, five recent decision summaries, task attention counts or unavailable, supported actions |
| list(W,kind?,status?,query?,cursor?,limit?) | revision, summaries and optional nextCursor. Default 25, maximum 50. Query maximum 128 characters. Bind cursor to filters, revision and last sequence. |
| detail(W,E) | revision, full entry and resolved sources with available or unavailable state |
| capture(W,chatId,messageId,range?) | captureId, candidate text, source label and requiresTargetConfirmation |
| prepareWrite(W,requestId,change) | ticket, expiry, normalized change, warnings, affected counts, revision and optional next latest handover |
| commit(W,requestId,ticket,change) | operation, revision and optional entryId/version. Receipt check compares canonical change. |
| prepareDraft(W,kind,sources,modelIdentifier,personaId?) | generation review with exact sanitized excerpts, exclusions and provider destination |
| generate(W,reviewId,operationId) | draftId, proposed body, evidence references, warnings and expiry |
| prepareTurn(W,turn,mode,selection?) | send review with exact reference block, selections, omitted items, remaining capacity and effective destination |
| cancel(W,handle) | cancelled, alreadySettled or abortRequested. Handle is a review, ticket, draft, capture or active generation operation ID. |
| prepareExport(W,E?,R) | exportId, revision, item count, proposed filename and expiry |
| deliverExport(W,exportId) | desktop saved/cancelled result or single-use HTTP download token |

**Shared shapes.** Summary contains id, title, kind, origin, status, version, createdAt and updatedAt. Detail adds body, successorId if present and sources. Resolved sources carry kind, capturedAt and allowed link IDs only. Source selection uses ordered unique chatId and messageId pairs with optional half-open UTF-16 offsets into persisted visible text. Reject split surrogate pairs, missing text and out-of-range selections. Cap at 32 sources and 64 KiB total. Handovers accept one current chat. Task references must resolve through backend evidence. Never process raw tool payloads. Unassigned capture requires explicit target confirmation and retains an unavailable link if later reassigned.

**Change union.** Every change has an action. Create takes kind, title, body and optional captureId or draftId (mutually exclusive), plus confirmedTarget when required. Edit takes E, V, title, body and optional matching draftId. Replace takes E, V, title and decision body. Archive, restore and delete take E and V. Clear and unregister take R. Relocate takes R, proposedPath and retain or clear. Bind the canonicalized path and old path in the ticket. Reuse existing WorkspaceService validation and in-use checks. Existing update and delete callers without valid review receive REVIEW_REQUIRED when memory would be affected. Clearing a brief uses delete. Recheck final content and return a new preview for any transformation. Assisted origin comes from a valid draft handle. Manual pasted text cannot be attributed reliably. Review handles are references, never authorization to execute tasks.

**Turn and review.** Turn takes chatId, userMessageId, text, modelIdentifier, optional personaId and optional reasoningEffort using existing DTO values. V1 permits new text conversations and exact failed first-turn retries. Reject nonempty prior history for this flow. Subsequent conversation uses ordinary history. Mode is new or continue. Omitted selection asks for defaults, explicit selection is the complete ordered list of entryId/version pairs, maximum 32. Empty selection routes to ordinary fresh chat. A review contains reviewId, expiresAt, purpose, revision, provider display name, sanitized endpoint identity, model, local/remote/unknown classification, warnings, content, token budget and exclusions by ID and reason. Revision of selection cancels the previous review and calls prepareTurn again.

Extend ChatSendMessageArgs with optional memoryReviewId in both transports. Only accept a single matching text user message with the reviewed UUID, no agent options or tool selections. Resolve workspace from persisted chat. Do not trust streamChannel as identity. A missing handle never triggers implicit recall. Explicit invalid handles always fail. For retries verify the saved UUID, original text, workspace snapshot and absence of a completed response. Never replace the original message. After uncertain provider delivery warn about charges before preparing another attempt.

### Send sequence and cancellation

~~~mermaid
sequenceDiagram
    participant U as Renderer
    participant B as Shared backend
    participant D as Core database
    participant P as Qualified provider
    U->>B: Prepare turn with selected IDs
    B->>D: Resolve chat, workspace, active versions and settings
    D-->>B: Scoped records
    B-->>U: Exact block, destination, omissions and review ID
    U->>B: Explicit send with review ID
    B->>B: Claim chat run and reserve review
    B->>D: Revalidate and persist ordinary user turn once
    B->>B: Rebuild guarded request at dispatch boundary
    alt Changed, cancelled or expired
        B-->>U: Stop and offer fresh review
    else Matching request
        B->>P: Consume approval and start one tool-free request
        P-->>B: Stream response
        B->>D: Persist ordinary assistant output
        B-->>U: Deliver stream and release run
    end
~~~

Implement the final gate at the qualified adapter’s outbound request boundary. Creating a lazy SDK stream is too early. Resolve credentials locally. Compare effective provider identity, endpoint, model, persona instructions, reasoning settings, guardrail policy, prompt, context bytes, registration and versions after middleware. Compare normalized semantic fields, excluding transport IDs and credentials. Reject unknown transformations. Use one process-local dispatch gate shared with relevant settings, workspace and memory writers. Hold it only through final local checks and synchronous request initiation. Release before awaiting network I/O. No automatic retries, redirects, fallback, title generation using the block or tool discovery. If an adapter cannot guarantee these properties, keep it unavailable for assisted use.

A review moves from ready to reserved to consumed. Cancel, expiry, eviction, restart or mismatch invalidates it. Permit at most 64 unexpired handles across review purposes, with five-minute TTL and bounded draft text. Reject new requests if all are reserved. Bind Electron to trusted sender window and HTTP to an ephemeral same-origin client session. Require origin and host validation on HTTP mutations, reads and streams carrying memory. Use a same-origin POST for download redemption, no token in URLs, no-store responses and attachment disposition. Reject cross-origin requests. These controls cannot defend against an already compromised host. Keep default loopback binding.

Budget the complete normalized request locally. Reserve configured output and a proposed 5% safety margin rounded up. Use the lesser of remaining tokens, 20% of verified window rounded down and 4,096 tokens. Also cap formatted memory at 32 KiB. Unknown capacity or missing conservative counter blocks assisted use. Never silently drop selected items. Order brief, chosen handover, newest active decisions and user-selected knowledge. Preview every exclusion. Raw history, tools, files and archived content are never implicit inputs.

Generation uses the same approval and dispatch checks, one active request per workspace, a 60-second proposed timeout and no persisted transcript. Accept only evidence IDs in the selected set. Map failed or cancelled task results to unresolved. Separate proposals, rejected alternatives and unverified statements. Reject invalid structured output. Plain-text-only adapters produce unverified notes. Recheck evidence before committing. Draft expiry preserves editable text locally with a warning that a new review is needed. Closing discards unsaved text.

### Failure and recovery contract

| Codes | Client action and backend guarantee |
| --- | --- |
| INVALID_INPUT, SECRET_DETECTED, POLICY_BLOCKED | Highlight field or explain block. No raw content in errors. No write or transmission. |
| UNAVAILABLE, SOURCE_UNCERTAIN | Same unavailable response for missing and foreign records. Offer manual entry for uncertain legacy provenance. |
| CONFLICT, CURSOR_STALE, REVIEW_REQUIRED, REVIEW_STALE | Reload affected revision, preserve edits, review again. Never overwrite automatically. |
| CAPACITY, UNSUPPORTED | Show omissions or capability reason, preserve selection and offer fresh chat. |
| BUSY, CANCELLED, TIMEOUT, DELIVERY_UNKNOWN | Release reservations and run resources in cleanup. After dispatch cancellation is best effort. Never replay automatically. |
| STORAGE_FAILED, EXPORT_INTERRUPTED | Reconcile by request ID or reload. Discard partial desktop temporary file. Terminate HTTP response as incomplete. Never chain deletion to download success. |

## Development tickets and release evidence

Each row is a reviewable ticket within the six PRs in the [delivery plan](workspace-memory.md). Dependencies run top to bottom within each PR. Each implementation PR owns tests, documentation and public boundary review. Keep incomplete paths disabled.

| PR and ticket | Acceptance evidence |
| --- | --- |
| 1A · WM-01 | Generate additive Drizzle migration. Fresh, populated and twice-opened PGlite fixtures preserve chats, paths and empty registrations. Roll back an interrupted transaction. |
| 1B · WM-05 | Prove source identity, legacy denial, separate capture after clear, replacement and deletion of successor, stale edits, receipt replay and simultaneous first-save versus removal. |
| 2A · WM-02, WM-03, WM-07 | Exercise identical generated IPC/HTTP fixtures for brief, manual handover, search, pagination and conflicts with inference blocked. |
| 2B · WM-04, WM-11 | Test Unicode capture, unassigned target, secret scanning with guardrails disabled, missing sources, export interruption and removal without touching files. |
| 3A · WM-06 | Golden fixtures for exact bytes, budget edges, omitted items, expired reviews, cross-window rejection and changed policies. |
| 3B · WM-10 | Qualify one local and one remote adapter. Fake endpoints must see one approved request, zero after denial. Verify cancellation before and after dispatch, UUID preservation, no tools and no hidden retries. |
| 4A · WM-09 | Electron and HTTP Playwright journeys cover registration, Remember, restart, provider change, correction, resume and Start fresh. Verify accessible review in four panels. |
| 5A · WM-08 | Validate manual fallback, mixed task outcomes, failed evidence, malformed model output, generation cancellation and reviewed saves against the labelled evaluation set. |
| 6A · WM-12 | Compare disabled, empty, populated and rollback builds. Rehearse backup restore, run the resource matrix and publish sanitized results. |
| Later · WM-13, WM-14 | Require separate acceptance of task snapshot retention and evidence of retrieval failures before agent integration or semantic indexing. |

**Pipeline changes.** Add generated-diff and migration checks to [PR CI](../.github/workflows/build_pr.yml), followed by deterministic transport suites and isolated HTTP then Electron builds. Retain [local checks](../pre-pr-checks.sh). Include a release smoke test for packaged migrations, offline operation and restore on each desktop OS. Keep benchmarks on stable machines. Gate on the parent design’s p95, CPU, RAM, accuracy and isolation thresholds. These checks are planned, not executed.

**Release blockers.** Verify manual entry for ambiguous historical sources. Demonstrate trusted caller binding in both hosts, transaction ordering under fault injection and adapter-level dispatch control before enabling preview. Disable generation and assisted send independently on incident. Preserve management, export and registration safeguards. Never downgrade across a lifecycle protection without a verified restore rehearsal.
