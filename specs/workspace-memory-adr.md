# ADR · Workspace Memory engine selection

Proposed for Studio · 22 December 2026 · reviewed against origin/main d7edd09

[Technical design](workspace-memory.md) · [Low-level design](workspace-memory-lld.md)

## Decision

Build the reviewed record lifecycle in Studio. Use Drizzle and PGlite for storage and literal search. Use existing model adapters for optional drafts after qualification. Add no memory framework, vector index, model download or service to V1. Keep the choice of future retrieval technology open.

The distinction matters on Monday morning. When a user chooses Continue, the latest approved handover is found by registration and confirmation sequence. If a decision changed on Sunday, its predecessor must be excluded even if it matches the question perfectly. These are transactional queries. Semantic ranking becomes useful when the user cannot find a relevant item by name.

Proceed with the persistence design independently of any retrieval experiment. Product acceptance of the LLD restrictions on older messages, first-turn use and tools remains outstanding. This ADR grants no implementation or release approval.

## Selection criteria

A replacement must work offline for manual operations in packaged Electron and local HTTP, require no additional account or operator-managed process, keep workspace removal and reviewed writes atomic, and allow zero inference until explicit authorization. It must also preserve provider choice and permit exact inspection of outgoing text. An undocumented capability remains unproven. No weighted score can offset a failed isolation test.

[Core dependencies](../packages/core/package.json) already include PGlite and Drizzle. [WorkspaceService](../packages/core/services/WorkspaceService.ts) owns registration changes. [ChatStreamingService](../packages/backend-common/services/ChatStreamingService.ts) converts messages, prepares task tools and initiates inference. Every candidate still needs Studio integration at these boundaries. A PostgreSQL driver or pgvector integration alone establishes neither compatibility with the embedded PGlite client nor participation in an existing Drizzle transaction.

## Options and trade-offs

| Option | Deployment, retrieval and provider fit | Work remaining and decision |
| --- | --- | --- |
| Studio records | Existing TypeScript backend in both hosts. Manual operations have no inference dependency. Optional generation uses configured models. | Implement lifecycle, search and review once. No second store to recover. Scans grow with workspace size and literal search misses paraphrases. **Select for V1.** |
| [Mem0 OSS](https://docs.mem0.ai/open-source/overview) | Embedded TypeScript candidate. Extraction, embeddings and vector search are valuable for recall. [Provider defaults and language support](https://docs.mem0.ai/components/llms/overview) require explicit configuration. | Prove an offline TypeScript combination with local embeddings, no automatic extraction, telemetry or external defaults, and deterministic deletion. Operating an independent write path duplicates review and recovery. **Shortlist for later recall tests.** |
| [Mastra Memory](https://mastra.ai/docs/memory/working-memory) | TypeScript resource or thread memory with model-driven updates. [Postgres vectors and local embeddings](https://mastra.ai/integrations/vectors/pg) offer a retrieval path. | Map resource to registration. Disable independent updates and automatic prompt inclusion. Verify local model packaging and storage adapters. Little of working memory remains useful under these constraints. **Reconsider for reviewed agent proposals.** |
| [Letta](https://docs.letta.com/self-hosting) | Local CLI or App Server with an agent runtime. A client SDK alone does not demonstrate an embedded record store. Local operation still requires checking model routing and tools. | Taking on agent state, tool restrictions, process lifecycle and upgrades duplicates existing execution responsibilities. **Defer unless persistent autonomous agents become a product goal.** |
| [Zep](https://www.getzep.com/) and [Graphiti](https://github.com/getzep/graphiti) | Hosted memory would require connectivity. The open-source temporal graph is a separate option. Its [Python package](https://github.com/getzep/graphiti/blob/main/pyproject.toml) introduces another runtime and graph storage decisions. | Qualify local extraction and embedding providers, graph isolation and deletion of derived facts. Temporal relationship queries have no V1 acceptance criterion. **Defer until those queries matter.** |
| [LangGraph Store](https://docs.langchain.com/oss/javascript/langgraph/persistence) | JavaScript namespaced documents and optional semantic indexing. An in-memory store serves tests. Durable deployment requires a compatible persistence path. | Namespaces help organize records but cannot enforce Studio registration checks. A custom PGlite store still leaves versioning, lifecycle and review in Studio. **Reconsider if multiple graph-based features need the same store.** |

No third-party option above has demonstrated a drop-in transaction boundary on Studio’s pinned stack in this review. This is a documentation assessment. No install, compatibility test, performance comparison or vendor price quote was performed.

## Ownership and cost

Core owns registration identity, entry versions, source eligibility, atomic replacement and deletion. Backend-common owns approval, cancellation, model qualification and final dispatch. Hosts deliver exports and establish caller identity. The static renderer displays backend results and collects explicit choices. No separate engine package or interchangeable framework interface is needed today.

The six-PR plan still applies. PRs 1–2 carry most of the local record implementation. A framework could reduce future retrieval work but would leave the transaction, transport, UI, generation safety and release tests in PRs 1–6. The main ongoing costs of the chosen path are schema maintenance, query performance and provider qualification. Manual use has no inference bill. Optional drafts and larger prompts consume model resources. Do not assume an SDK license removes model or hosting charges.

### Distribution screen

Studio ships under [AGPL v3](../LICENSE). Upstream repositories identify [Mem0](https://github.com/mem0ai/mem0), [Letta Code](https://github.com/letta-ai/letta-code) and [Graphiti core](https://github.com/getzep/graphiti/blob/main/pyproject.toml) as Apache-2.0 and [LangGraph.js](https://github.com/langchain-ai/langgraphjs) as MIT. [Mastra’s license](https://github.com/mastra-ai/mastra/blob/main/LICENSE.md) distinguishes enterprise directories from Apache-licensed material. These permissive licenses generally allow commercial use subject to their conditions. Hosted Zep terms, model weights, graph databases and SDK distributions require separate checks. Before adoption pin the exact artifacts, verify redistribution and commercial rights, audit transitive licenses and network defaults, preserve notices and exclude unclear components. No third-party code is incorporated here.

## Resource and evidence plan

Use the [existing resource targets](workspace-memory.md#resource-plan) as incremental limits. Idle ≤5 MiB and <0.5% of one logical core, search ≤32 MiB and ≤150 ms CPU, search p95 ≤300 ms and overview p95 ≤500 ms at 1,000 entries. These are targets. No candidate has measured results. Compare process trees including child services and peak WASM heap. Report installed size, index size, startup, rebuild time and local model RAM separately. For scale, 10,000 vectors of 384 float32 dimensions alone occupy about 14.65 MiB before metadata, indexes and embedding weights.

1. Benchmark native search first on the LLD fixtures at 0, 1,000 and 10,000 entries, one and four panels, cold and warm. Use the same hardware, 100 warm iterations and recorded CPU time. If latency alone fails, profile scans and test a compatible text index. Confirm extension availability on the pinned build before assuming trigram support.
2. If users miss relevant entries, compare literal search, a local embedding model with [PGlite vector support](https://pglite.dev/extensions/) and embedded Mem0 with the same model where supported. Verify extension compatibility separately. Use 100 held-out multilingual queries with labelled active records, paraphrases, superseded decisions and foreign near-duplicates. Compute mean recall@5 as the fraction of each query’s relevant IDs present in its first five results, averaged over queries with relevant items. Report false suggestions on empty-answer cases separately.
3. Require at least ten percentage points over literal search, zero foreign or stale results, existing resource budgets and offline packaged tests on Windows, macOS and Linux. Prefer the smaller verified dependency set when effectiveness is equivalent. Include a framework only if it improves retrieval or demonstrably removes maintenance work over the direct vector baseline.
4. In isolated Electron and HTTP fixtures deny outbound traffic, record attempted calls and use synthetic canaries. Exercise disabled settings, cancellation, simultaneous replace/search, deletion, crash during indexing, restart, folder reuse, restore and uninstall. Require zero unapproved transmissions, automatic writes or tool calls. Routine CI uses deterministic fixtures without credentials. Run hardware comparisons separately before adoption.

## Exit strategy

A future index may return candidate IDs and scores only. Partition by registration and epoch before lookup. Recheck active status, version and source scope in core before displaying any suggestion. Keep index revisions tied to committed records. On mismatch discard results and use literal search. Never allow the index to supply prompt text, grant approval or become the only copy. Treat embeddings as sensitive derived data. Verify purge on clear, unregister and recovery, including interrupted cleanup.

Disable a failing retrieval adapter, stop indexing, purge derived state and retain reviewed entries, management and Markdown export. A failure of assisted generation or dispatch disables those paths independently. Preserve registration safeguards during rollback. Reopen this decision when measured search failures, temporal queries or agent requirements change the trade-off.
