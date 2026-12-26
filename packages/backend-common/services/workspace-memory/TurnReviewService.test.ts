import { randomUUID } from 'node:crypto';
import { DatabaseManager } from 'core/database/DatabaseManager';
import { chat, message } from 'core/database/schema/schema';
import { ModelProviderTypeEnum } from 'core/database/schema/modelProviderSchema';
import type { GuardrailsConfigView, ProviderWithModels } from 'core/dto';
import { WorkspaceMemoryRepository } from 'core/repositories/WorkspaceMemoryRepository';
import { WorkspaceRepository } from 'core/repositories/WorkspaceRepository';
import { ChatService } from 'core/services/ChatService';
import { GuardrailsService } from 'core/services/GuardrailsService';
import { ModelProviderService } from 'core/services/ModelProviderService';
import { PersonaService } from 'core/services/PersonaService';
import { UserProfileService } from 'core/services/UserProfileService';
import { WorkspaceMemoryService } from 'core/services/WorkspaceMemoryService';
import { WorkspaceService } from 'core/services/WorkspaceService';
import { createTestDb } from 'core/test-utils/testDb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AcpAgentRuntimeService } from '../AcpAgentRuntimeService';
import { ModelTurnPreparation } from '../ModelTurnPreparation';
import type { WorkspaceExecutionLockService } from '../WorkspaceExecutionLockService';
import { MemoryApplicationService } from './MemoryApplicationService';
import { ReviewRegistry } from './ReviewRegistry';
import { TurnReviewService } from './TurnReviewService';
import { WorkspaceMemoryDispatchGate } from './WorkspaceMemoryDispatchGate';
import type { WorkspaceMemoryExportSink } from './WorkspaceMemoryExportSink';

function baseGuardrailsConfig(overrides: Partial<GuardrailsConfigView> = {}): GuardrailsConfigView {
    return {
        id: 'guardrails-default',
        createdAt: new Date('2026-01-01T00:00:00Z'),
        enabled: true,
        injectionEnabled: true,
        injectionMode: 'pattern',
        injectionThreshold: 0.7,
        leakageEnabled: false,
        leakageMode: 'pattern',
        leakageThreshold: 0.7,
        piiEnabled: false,
        piiMode: 'redact',
        secretEnabled: true,
        secretMode: 'block',
        ...overrides,
    };
}

describe('TurnReviewService (WM-06, WM-10)', () => {
    let cleanup: () => Promise<void>;
    let db: Awaited<ReturnType<typeof createTestDb>>['db'];
    let workspaceId: string;
    let chatId: string;
    let epoch: string;
    let wmService: WorkspaceMemoryService;
    let reviewRegistry: ReviewRegistry;
    let turnReviewService: TurnReviewService;
    let flags: { tasks: boolean; workspaceMemory: boolean };
    let providers: ProviderWithModels[];
    let guardrailConfig: GuardrailsConfigView;
    let evaluateResult: { passed: boolean; blocked: boolean; redacted: boolean; sanitizedText?: string };
    let sanitizeFn: (text: string) => Promise<string>;
    let entryId: string;

    beforeEach(async () => {
        const testDb = await createTestDb();
        db = testDb.db;
        cleanup = testDb.close;

        const dbManager = {
            getInstance: () => {
                return db;
            },
        } as unknown as DatabaseManager;

        const wsRepo = new WorkspaceRepository(dbManager);
        const wsService = new WorkspaceService(wsRepo);
        const wmRepo = new WorkspaceMemoryRepository(dbManager);
        wmService = new WorkspaceMemoryService(wmRepo);

        flags = { tasks: false, workspaceMemory: true };
        const userProfileService = {
            getExperimentalFlags: vi.fn().mockImplementation(async () => {
                return flags;
            }),
        } as unknown as UserProfileService;

        providers = [
            {
                id: randomUUID(),
                name: 'local-ollama',
                type: ModelProviderTypeEnum.OLLAMA,
                apiUrl: 'http://127.0.0.1:11434',
                apiKey: null,
                createdAt: new Date(),
                updatedAt: new Date('2026-01-01T00:00:00Z'),
                models: [
                    {
                        id: randomUUID(),
                        providerId: 'local-ollama',
                        modelId: 'llama3.2',
                        name: 'Llama 3.2',
                        contextWindow: 32768,
                        reasoning: false,
                        vision: false,
                        lastUpdatedByProvider: new Date('2026-01-01T00:00:00Z'),
                        createdAt: new Date(),
                        updatedAt: new Date(),
                    },
                ],
            } as unknown as ProviderWithModels,
        ];

        guardrailConfig = baseGuardrailsConfig();
        evaluateResult = { passed: true, blocked: false, redacted: false };
        sanitizeFn = async (text: string) => {
            return text;
        };

        const modelProviderService = {
            getProvidersWithModels: vi.fn().mockImplementation(async () => {
                return providers;
            }),
        } as unknown as ModelProviderService;
        const personaService = {
            getById: vi.fn().mockResolvedValue(undefined),
            getByName: vi.fn().mockResolvedValue(undefined),
        } as unknown as PersonaService;
        const guardrailsService = {
            getConfig: vi.fn().mockImplementation(async () => {
                return guardrailConfig;
            }),
            sanitizeInput: vi.fn().mockImplementation(async (text: string) => {
                return sanitizeFn(text);
            }),
            evaluateText: vi.fn().mockImplementation(async () => {
                return evaluateResult;
            }),
        } as unknown as GuardrailsService;

        const chatService = {
            getChatById: vi.fn().mockImplementation(async (id: string) => {
                const [row] = await db
                    .select()
                    .from(chat)
                    .where((await import('drizzle-orm')).eq(chat.id, id));
                if (!row) return undefined;
                const msgs = await db
                    .select()
                    .from(message)
                    .where((await import('drizzle-orm')).eq(message.chatId, id));
                return { ...row, messages: msgs };
            }),
        } as unknown as ChatService;

        const dispatchGate = new WorkspaceMemoryDispatchGate();
        reviewRegistry = new ReviewRegistry();
        const appService = new MemoryApplicationService(
            wmService,
            wsService,
            userProfileService,
            { isWorkspaceBusy: vi.fn().mockReturnValue(false) } as unknown as WorkspaceExecutionLockService,
            { evictWorkspace: vi.fn() } as unknown as AcpAgentRuntimeService,
            dispatchGate,
            reviewRegistry,
            { deliver: vi.fn() } as unknown as WorkspaceMemoryExportSink,
        );

        const preparation = new ModelTurnPreparation(modelProviderService, personaService, guardrailsService);
        turnReviewService = new TurnReviewService(
            wmService,
            chatService,
            guardrailsService,
            preparation,
            reviewRegistry,
            dispatchGate,
            appService,
        );

        const ws = await wsRepo.create({
            name: 'Gamma',
            rawPath: '/tmp/gamma-wm-turn-test',
            canonicalPath: '/tmp/gamma-wm-turn-test',
        });
        workspaceId = ws.id;
        epoch = ws.id;

        chatId = randomUUID();
        await db.insert(chat).values({ id: chatId, title: 'New Chat', workspaceId: workspaceId });

        entryId = randomUUID();
        const created = await wmService.create({
            workspaceId: workspaceId,
            requestId: randomUUID(),
            entryId: entryId,
            kind: 'brief',
            origin: 'manual',
            title: 'Project Brief',
            body: { overview: 'Keep API surface minimal and verified.' },
            sources: [{ kind: 'manual' }],
        });
        epoch = created.epoch;
    });

    afterEach(async () => {
        await cleanup();
    });

    it('blocks prepareTurn when preview flag is disabled', async () => {
        flags.workspaceMemory = false;
        const res = await turnReviewService.prepareTurn(
            {
                workspaceId: workspaceId,
                chatId: chatId,
                userMessageId: randomUUID(),
                text: 'Summarize status',
                modelIdentifier: 'local-ollama:llama3.2',
                mode: 'new',
            },
            'electron-wc-1',
        );
        expect(res).toMatchObject({ ok: false, code: 'POLICY_BLOCKED' });
    });

    it('rejects unverified default 128000 context window from preparing an approved turn', async () => {
        providers[0].models[0].contextWindow = 128000;
        providers[0].models[0].lastUpdatedByProvider = null;

        const res = await turnReviewService.prepareTurn(
            {
                workspaceId: workspaceId,
                chatId: chatId,
                userMessageId: randomUUID(),
                text: 'Summarize status',
                modelIdentifier: 'local-ollama:llama3.2',
                mode: 'new',
            },
            'electron-wc-1',
        );
        expect(res).toMatchObject({ ok: false, code: 'UNSUPPORTED' });
    });

    it('authorizes an exact matching first turn and rejects replay, cross-window, cancel, and stale mutations', async () => {
        const userMessageId = randomUUID();
        const prepared = await turnReviewService.prepareTurn(
            {
                workspaceId: workspaceId,
                chatId: chatId,
                userMessageId: userMessageId,
                text: 'Summarize status',
                modelIdentifier: 'local-ollama:llama3.2',
                mode: 'new',
            },
            'electron-wc-1',
        );
        expect(prepared.ok).toBe(true);
        if (!prepared.ok) return;
        expect(prepared.data.destinationClass).toBe('local');
        expect(prepared.data.toolFreeDisclosed).toBe(true);
        expect(prepared.data.included[0].id).toBe(entryId);

        const baseDispatch = {
            memoryReviewId: prepared.data.reviewId,
            callerId: 'electron-wc-1',
            chatId: chatId,
            userMessageId: userMessageId,
            rawPromptText: 'Summarize status',
            modelIdentifier: 'local-ollama:llama3.2',
            runtime: 'model' as const,
            hasTools: false,
            hasAttachments: false,
            abortSignal: new AbortController().signal,
        };

        // Cross-window caller must fail.
        await expect(
            turnReviewService.authorizeAtDispatch({ ...baseDispatch, callerId: 'electron-wc-9' }),
        ).rejects.toMatchObject({ code: 'REVIEW_STALE' });

        // Tools, attachments, and ACP runtime must fail.
        await expect(turnReviewService.authorizeAtDispatch({ ...baseDispatch, hasTools: true })).rejects.toMatchObject({
            code: 'UNSUPPORTED',
        });
        await expect(
            turnReviewService.authorizeAtDispatch({ ...baseDispatch, hasAttachments: true }),
        ).rejects.toMatchObject({ code: 'UNSUPPORTED' });
        await expect(
            turnReviewService.authorizeAtDispatch({ ...baseDispatch, runtime: 'agent' }),
        ).rejects.toMatchObject({ code: 'UNSUPPORTED' });

        // Prompt change after review must fail.
        await expect(
            turnReviewService.authorizeAtDispatch({ ...baseDispatch, rawPromptText: 'Different prompt' }),
        ).rejects.toMatchObject({ code: 'REVIEW_STALE' });

        // Guardrail policy change after review must fail.
        guardrailConfig = baseGuardrailsConfig({ piiEnabled: true });
        await expect(turnReviewService.authorizeAtDispatch(baseDispatch)).rejects.toMatchObject({
            code: 'REVIEW_STALE',
        });
        guardrailConfig = baseGuardrailsConfig();

        // Provider revision change after review must fail.
        providers[0].updatedAt = new Date('2026-02-01T00:00:00Z');
        await expect(turnReviewService.authorizeAtDispatch(baseDispatch)).rejects.toMatchObject({
            code: 'REVIEW_STALE',
        });
        providers[0].updatedAt = new Date('2026-01-01T00:00:00Z');

        // Exact authorized dispatch succeeds once, then consume prevents replay.
        const auth = await turnReviewService.authorizeAtDispatch(baseDispatch);
        expect(auth.isRetry).toBe(false);
        expect(auth.epoch).toBe(epoch);
        auth.consume();

        await expect(turnReviewService.authorizeAtDispatch(baseDispatch)).rejects.toMatchObject({
            code: 'REVIEW_STALE',
        });
    });

    it('rejects dispatch when workspace memory changes or approval is cancelled or expired', async () => {
        const userMessageId = randomUUID();
        const prepared = await turnReviewService.prepareTurn(
            {
                workspaceId: workspaceId,
                chatId: chatId,
                userMessageId: userMessageId,
                text: 'Check status',
                modelIdentifier: 'local-ollama:llama3.2',
                mode: 'new',
            },
            'http-session-1',
        );
        expect(prepared.ok).toBe(true);
        if (!prepared.ok) return;

        // Mutate workspace entry version after review.
        await wmService.edit({
            workspaceId: workspaceId,
            requestId: randomUUID(),
            entryId: entryId,
            expectedVersion: 1,
            title: 'Project Brief',
            body: { overview: 'Updated scope after review.' },
        });

        await expect(
            turnReviewService.authorizeAtDispatch({
                memoryReviewId: prepared.data.reviewId,
                callerId: 'http-session-1',
                chatId: chatId,
                userMessageId: userMessageId,
                rawPromptText: 'Check status',
                modelIdentifier: 'local-ollama:llama3.2',
                runtime: 'model',
                hasTools: false,
                hasAttachments: false,
                abortSignal: new AbortController().signal,
            }),
        ).rejects.toMatchObject({ code: 'REVIEW_STALE' });

        // Cancelled handle produces zero authorization.
        const second = await turnReviewService.prepareTurn(
            {
                workspaceId: workspaceId,
                chatId: chatId,
                userMessageId: userMessageId,
                text: 'Check status',
                modelIdentifier: 'local-ollama:llama3.2',
                mode: 'new',
            },
            'http-session-1',
        );
        expect(second.ok).toBe(true);
        if (!second.ok) return;
        reviewRegistry.cancel(second.data.reviewId, 'http-session-1');

        await expect(
            turnReviewService.authorizeAtDispatch({
                memoryReviewId: second.data.reviewId,
                callerId: 'http-session-1',
                chatId: chatId,
                userMessageId: userMessageId,
                rawPromptText: 'Check status',
                modelIdentifier: 'local-ollama:llama3.2',
                runtime: 'model',
                hasTools: false,
                hasAttachments: false,
                abortSignal: new AbortController().signal,
            }),
        ).rejects.toMatchObject({ code: 'REVIEW_STALE' });
    });

    it('permits exact failed first-turn retry while preserving original snapshot and rejects second turns', async () => {
        const firstUserId = randomUUID();
        const originalSnapshot = {
            path: '/tmp/original-snapshot-path',
            registrationId: workspaceId,
            registrationEpoch: epoch,
        };
        await db.insert(message).values({
            id: firstUserId,
            chatId: chatId,
            role: 'user',
            text: 'First attempt',
            workspaceSnapshot: originalSnapshot,
        });

        const prepared = await turnReviewService.prepareTurn(
            {
                workspaceId: workspaceId,
                chatId: chatId,
                userMessageId: firstUserId,
                text: 'First attempt',
                modelIdentifier: 'local-ollama:llama3.2',
                mode: 'new',
            },
            'electron-wc-2',
        );
        expect(prepared.ok).toBe(true);
        if (!prepared.ok) return;

        const auth = await turnReviewService.authorizeAtDispatch({
            memoryReviewId: prepared.data.reviewId,
            callerId: 'electron-wc-2',
            chatId: chatId,
            userMessageId: firstUserId,
            rawPromptText: 'First attempt',
            modelIdentifier: 'local-ollama:llama3.2',
            runtime: 'model',
            hasTools: false,
            hasAttachments: false,
            abortSignal: new AbortController().signal,
        });
        expect(auth.isRetry).toBe(true);
        expect(auth.existingSnapshot).toEqual(originalSnapshot);
        auth.consume();

        // Adding an assistant reply turns the chat into a multi-turn conversation.
        await db.insert(message).values({
            id: randomUUID(),
            chatId: chatId,
            role: 'assistant',
            text: 'Reply',
            workspaceSnapshot: originalSnapshot,
        });

        const secondTurn = await turnReviewService.prepareTurn(
            {
                workspaceId: workspaceId,
                chatId: chatId,
                userMessageId: randomUUID(),
                text: 'Second turn',
                modelIdentifier: 'local-ollama:llama3.2',
                mode: 'new',
            },
            'electron-wc-2',
        );
        expect(secondTurn).toMatchObject({ ok: false, code: 'UNSUPPORTED' });
    });
});
