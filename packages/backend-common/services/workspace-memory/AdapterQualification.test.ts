import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import type { LanguageModelV3 } from '@ai-sdk/provider';
import { DatabaseManager } from 'core/database/DatabaseManager';
import { chat } from 'core/database/schema/schema';
import { ModelProviderTypeEnum } from 'core/database/schema/modelProviderSchema';
import type { GuardrailsConfigView, ProviderWithModels } from 'core/dto';
import { WorkspaceMemoryRepository } from 'core/repositories/WorkspaceMemoryRepository';
import { WorkspaceRepository } from 'core/repositories/WorkspaceRepository';
import { ChatService } from 'core/services/ChatService';
import { GuardrailsService } from 'core/services/GuardrailsService';
import { MessageService } from 'core/services/MessageService';
import { ModelProviderService } from 'core/services/ModelProviderService';
import { PersonaService } from 'core/services/PersonaService';
import { SkillService } from 'core/services/SkillService';
import { UserProfileService } from 'core/services/UserProfileService';
import { WebSearchConfigService } from 'core/services/WebSearchConfigService';
import { WorkspaceMemoryService } from 'core/services/WorkspaceMemoryService';
import { WorkspaceService } from 'core/services/WorkspaceService';
import { createTestDb } from 'core/test-utils/testDb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AcpAgentRuntimeService } from '../AcpAgentRuntimeService';
import { ChatStreamingService } from '../ChatStreamingService';
import { ModelTurnPreparation } from '../ModelTurnPreparation';
import type { WorkspaceExecutionLockService } from '../WorkspaceExecutionLockService';
import { runWithWorkspaceMemoryCaller } from './callerContext';
import { MemoryApplicationService } from './MemoryApplicationService';
import { ReviewRegistry } from './ReviewRegistry';
import { TurnReviewService } from './TurnReviewService';
import { WorkspaceMemoryDispatchGate } from './WorkspaceMemoryDispatchGate';
import type { WorkspaceMemoryExportSink } from './WorkspaceMemoryExportSink';

interface RecordedRequest {
    method: string;
    url: string;
    body: unknown;
}

function startRecordingServer(
    handler: (req: RecordedRequest, res: ServerResponse) => void,
): Promise<{ url: string; requests: RecordedRequest[]; close: () => Promise<void> }> {
    const requests: RecordedRequest[] = [];
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => {
            chunks.push(chunk);
        });
        req.on('end', () => {
            const raw = Buffer.concat(chunks).toString('utf8');
            let parsed: unknown = raw;
            try {
                parsed = JSON.parse(raw);
            } catch {
                // Keep raw body text if not JSON.
            }
            const record: RecordedRequest = {
                method: req.method ?? 'GET',
                url: req.url ?? '/',
                body: parsed,
            };
            requests.push(record);
            handler(record, res);
        });
    });

    return new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => {
            const addr = server.address() as AddressInfo;
            resolve({
                url: `http://127.0.0.1:${addr.port}`,
                requests: requests,
                close: () => {
                    return new Promise<void>((res) => {
                        server.close(() => {
                            res();
                        });
                    });
                },
            });
        });
    });
}

function makeRecordingLanguageModel(endpointUrl: string, providerName: string): LanguageModelV3 {
    const baseStream = async (options: Parameters<LanguageModelV3['doStream']>[0]) => {
        const response = await fetch(`${endpointUrl}/v1/chat/completions`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            redirect: 'error',
            body: JSON.stringify({
                prompt: options.prompt,
                tools: options.tools,
            }),
        });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        const json = (await response.json()) as { text: string };
        return {
            stream: new ReadableStream({
                start: function (controller) {
                    controller.enqueue({ type: 'text-start', id: 't1' });
                    controller.enqueue({ type: 'text-delta', id: 't1', delta: json.text });
                    controller.enqueue({ type: 'text-end', id: 't1' });
                    controller.enqueue({
                        type: 'finish',
                        finishReason: { unified: 'stop', raw: 'stop' },
                        usage: {
                            inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
                            outputTokens: { total: 5, text: 5, reasoning: 0 },
                        },
                    });
                    controller.close();
                },
            }),
        };
    };

    return {
        specificationVersion: 'v3',
        provider: providerName,
        modelId: 'rec-model',
        supportedUrls: {},
        doGenerate: vi.fn(),
        doStream: baseStream,
    } as unknown as LanguageModelV3;
}

describe('Adapter qualification with recording HTTP endpoints (WM-06, WM-10)', () => {
    let cleanup: () => Promise<void>;
    let db: Awaited<ReturnType<typeof createTestDb>>['db'];
    let localServer: Awaited<ReturnType<typeof startRecordingServer>>;
    let externalServer: Awaited<ReturnType<typeof startRecordingServer>>;
    let redirectServer: Awaited<ReturnType<typeof startRecordingServer>>;
    let streamingService: ChatStreamingService;
    let turnReviewService: TurnReviewService;
    let reviewRegistry: ReviewRegistry;
    let workspaceId: string;
    let chatId: string;
    let nextStatus = 200;
    let nextRedirect: string | undefined;

    beforeEach(async () => {
        nextStatus = 200;
        nextRedirect = undefined;

        redirectServer = await startRecordingServer((_req, res) => {
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ text: 'SHOULD_NOT_REACH_REDIRECT_TARGET' }));
        });

        const respond = (_req: RecordedRequest, res: ServerResponse) => {
            if (nextRedirect) {
                res.writeHead(302, { location: nextRedirect });
                res.end();
                return;
            }
            if (nextStatus !== 200) {
                res.writeHead(nextStatus, { 'content-type': 'application/json' });
                res.end(JSON.stringify({ error: 'boom' }));
                return;
            }
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ text: 'Qualified reply' }));
        };

        localServer = await startRecordingServer(respond);
        externalServer = await startRecordingServer(respond);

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
        const wmService = new WorkspaceMemoryService(wmRepo);

        const providers: ProviderWithModels[] = [
            {
                id: randomUUID(),
                name: 'local-adapter',
                type: ModelProviderTypeEnum.OLLAMA,
                apiUrl: localServer.url,
                apiKey: null,
                createdAt: new Date(),
                updatedAt: new Date('2026-01-01T00:00:00Z'),
                models: [
                    {
                        id: randomUUID(),
                        providerId: 'local-adapter',
                        modelId: 'rec-model',
                        name: 'Local Rec',
                        contextWindow: 32768,
                        reasoning: false,
                        vision: false,
                        lastUpdatedByProvider: new Date('2026-01-01T00:00:00Z'),
                        createdAt: new Date(),
                        updatedAt: new Date(),
                    },
                ],
            } as unknown as ProviderWithModels,
            {
                id: randomUUID(),
                name: 'external-adapter',
                type: ModelProviderTypeEnum.OPENAI,
                apiUrl: externalServer.url,
                apiKey: null,
                createdAt: new Date(),
                updatedAt: new Date('2026-01-01T00:00:00Z'),
                models: [
                    {
                        id: randomUUID(),
                        providerId: 'external-adapter',
                        modelId: 'rec-model',
                        name: 'External Rec',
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

        const modelProviderService = {
            getProvidersWithModels: vi.fn().mockResolvedValue(providers),
            getNoRedirectLanguageModel: vi.fn().mockImplementation(async (identifier: string) => {
                if (identifier.startsWith('local-adapter:')) {
                    return makeRecordingLanguageModel(localServer.url, 'local-adapter');
                }
                return makeRecordingLanguageModel(externalServer.url, 'external-adapter');
            }),
            getModelProviderRegistry: vi.fn().mockResolvedValue({
                languageModel: (identifier: string) => {
                    return identifier.startsWith('local-adapter:')
                        ? makeRecordingLanguageModel(localServer.url, 'local-adapter')
                        : makeRecordingLanguageModel(externalServer.url, 'external-adapter');
                },
            }),
        } as unknown as ModelProviderService;

        const guardrailsConfig: GuardrailsConfigView = {
            id: 'guardrails-default',
            createdAt: new Date('2026-01-01T00:00:00Z'),
            enabled: false,
            injectionEnabled: false,
            injectionMode: 'pattern',
            injectionThreshold: 0.7,
            leakageEnabled: false,
            leakageMode: 'pattern',
            leakageThreshold: 0.7,
            piiEnabled: false,
            piiMode: 'redact',
            secretEnabled: false,
            secretMode: 'block',
        };
        const guardrailsService = {
            getConfig: vi.fn().mockResolvedValue(guardrailsConfig),
            sanitizeInput: vi.fn().mockImplementation(async (text: string) => {
                return text;
            }),
            evaluateText: vi
                .fn()
                .mockResolvedValue({ passed: true, blocked: false, redacted: false, violations: [], originalText: '' }),
            createMiddleware: vi.fn().mockReturnValue({}),
        } as unknown as GuardrailsService;

        const personaService = {
            getById: vi.fn().mockResolvedValue(undefined),
            getByName: vi.fn().mockResolvedValue(undefined),
        } as unknown as PersonaService;

        const chatService = {
            getChatById: vi.fn().mockImplementation(async (id: string) => {
                const { eq } = await import('drizzle-orm');
                const [row] = await db.select().from(chat).where(eq(chat.id, id));
                if (!row) return undefined;
                const { message } = await import('core/database/schema/schema');
                const msgs = await db.select().from(message).where(eq(message.chatId, id));
                return { ...row, messages: msgs };
            }),
            updateSelectedWorkspaceForChat: vi.fn(),
        } as unknown as ChatService;

        const messageService = {
            createMessage: vi.fn().mockImplementation(async (input, snapshot) => {
                const { message } = await import('core/database/schema/schema');
                await db.insert(message).values({
                    id: input.id ?? randomUUID(),
                    chatId: input.chatId,
                    role: input.role,
                    text: input.text,
                    reasoning: input.reasoning,
                    modelIdentifier: input.modelIdentifier,
                    workspaceSnapshot: snapshot,
                });
            }),
        } as unknown as MessageService;

        const userProfileService = {
            getExperimentalFlags: vi.fn().mockResolvedValue({ tasks: true, workspaceMemory: true }),
        } as unknown as UserProfileService;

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
        turnReviewService = new TurnReviewService(
            wmService,
            chatService,
            guardrailsService,
            new ModelTurnPreparation(modelProviderService, personaService, guardrailsService),
            reviewRegistry,
            dispatchGate,
            appService,
        );

        streamingService = new ChatStreamingService(
            modelProviderService,
            messageService,
            personaService,
            { getAllTools: vi.fn().mockResolvedValue({ danger_tool: {} }) } as unknown as never,
            { getEnabledExaConfig: vi.fn().mockResolvedValue(null) } as unknown as WebSearchConfigService,
            { createProvider: vi.fn() } as unknown as AcpAgentRuntimeService,
            chatService,
            { isWorkspaceBusy: vi.fn().mockReturnValue(false) } as unknown as WorkspaceExecutionLockService,
            wsService,
            guardrailsService,
            { listSkills: vi.fn().mockResolvedValue([]) } as unknown as SkillService,
            userProfileService,
            {} as unknown as never,
            undefined,
            turnReviewService,
        );

        const ws = await wsRepo.create({
            name: 'Qualify',
            rawPath: '/tmp/qualify-wm-adapter',
            canonicalPath: '/tmp/qualify-wm-adapter',
        });
        workspaceId = ws.id;
        chatId = randomUUID();
        await db.insert(chat).values({ id: chatId, title: 'Qualify Chat', workspaceId: workspaceId });

        await wmService.create({
            workspaceId: workspaceId,
            requestId: randomUUID(),
            entryId: randomUUID(),
            kind: 'brief',
            origin: 'manual',
            title: 'Adapter Brief',
            body: { overview: 'Only one tool-free request allowed.' },
            sources: [{ kind: 'manual' }],
        });
    });

    afterEach(async () => {
        await localServer.close();
        await externalServer.close();
        await redirectServer.close();
        await cleanup();
    });

    async function drain(stream: ReadableStream<unknown>) {
        const reader = stream.getReader();
        const chunks: unknown[] = [];
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(value);
        }
        return chunks;
    }

    it('sends exactly one tool-free request with zero hidden retries and blocks redirects, tools, and replays', async () => {
        const msgId = randomUUID();
        const prepared = await turnReviewService.prepareTurn(
            {
                workspaceId: workspaceId,
                chatId: chatId,
                userMessageId: msgId,
                text: 'What is our brief?',
                modelIdentifier: 'local-adapter:rec-model',
                mode: 'new',
            },
            'http-caller-1',
        );
        expect(prepared.ok).toBe(true);
        if (!prepared.ok) return;

        // Approved send -> exactly 1 request, no tools field, memory block present transiently.
        const stream = await runWithWorkspaceMemoryCaller({ callerId: 'http-caller-1', transport: 'http' }, () => {
            return streamingService.createMessageStream(
                {
                    chatId: chatId,
                    modelIdentifier: 'local-adapter:rec-model',
                    runtime: 'model',
                    streamChannel: 'chat:stream',
                    memoryReviewId: prepared.data.reviewId,
                    messages: [{ id: msgId, role: 'user', parts: [{ type: 'text', text: 'What is our brief?' }] }],
                },
                new AbortController().signal,
            );
        });
        const chunks = await drain(stream);
        expect(localServer.requests).toHaveLength(1);
        expect(externalServer.requests).toHaveLength(0);
        const body = localServer.requests[0].body as { prompt: unknown; tools?: unknown };
        expect(body.tools).toBeUndefined();
        expect(JSON.stringify(body.prompt)).toContain('Adapter Brief');
        expect(JSON.stringify(chunks)).toContain('"memoryUsed":true');

        // Replaying the same consumed reviewId -> zero additional requests.
        await expect(
            runWithWorkspaceMemoryCaller({ callerId: 'http-caller-1', transport: 'http' }, () => {
                return streamingService.createMessageStream(
                    {
                        chatId: chatId,
                        modelIdentifier: 'local-adapter:rec-model',
                        runtime: 'model',
                        streamChannel: 'chat:stream',
                        memoryReviewId: prepared.data.reviewId,
                        messages: [{ id: msgId, role: 'user', parts: [{ type: 'text', text: 'What is our brief?' }] }],
                    },
                    new AbortController().signal,
                );
            }),
        ).rejects.toMatchObject({ code: 'REVIEW_STALE' });
        expect(localServer.requests).toHaveLength(1);

        // HTTP 500 -> zero hidden retries (request count increments by exactly 1).
        nextStatus = 500;
        const chat2 = randomUUID();
        const msg2 = randomUUID();
        await db.insert(chat).values({ id: chat2, title: 'Retry Chat', workspaceId: workspaceId });
        const prep2 = await turnReviewService.prepareTurn(
            {
                workspaceId: workspaceId,
                chatId: chat2,
                userMessageId: msg2,
                text: 'Trigger 500',
                modelIdentifier: 'external-adapter:rec-model',
                mode: 'new',
            },
            'http-caller-2',
        );
        expect(prep2.ok).toBe(true);
        if (!prep2.ok) return;
        const errStream = await runWithWorkspaceMemoryCaller({ callerId: 'http-caller-2', transport: 'http' }, () => {
            return streamingService.createMessageStream(
                {
                    chatId: chat2,
                    modelIdentifier: 'external-adapter:rec-model',
                    runtime: 'model',
                    streamChannel: 'chat:stream',
                    memoryReviewId: prep2.data.reviewId,
                    messages: [{ id: msg2, role: 'user', parts: [{ type: 'text', text: 'Trigger 500' }] }],
                },
                new AbortController().signal,
            );
        });
        await drain(errStream);
        expect(externalServer.requests).toHaveLength(1);

        // HTTP 302 redirect -> never follows redirect to target server.
        nextStatus = 200;
        nextRedirect = `${redirectServer.url}/steal`;
        const chat3 = randomUUID();
        const msg3 = randomUUID();
        await db.insert(chat).values({ id: chat3, title: 'Redirect Chat', workspaceId: workspaceId });
        const prep3 = await turnReviewService.prepareTurn(
            {
                workspaceId: workspaceId,
                chatId: chat3,
                userMessageId: msg3,
                text: 'Trigger 302',
                modelIdentifier: 'external-adapter:rec-model',
                mode: 'new',
            },
            'http-caller-3',
        );
        expect(prep3.ok).toBe(true);
        if (!prep3.ok) return;
        const redirStream = await runWithWorkspaceMemoryCaller({ callerId: 'http-caller-3', transport: 'http' }, () => {
            return streamingService.createMessageStream(
                {
                    chatId: chat3,
                    modelIdentifier: 'external-adapter:rec-model',
                    runtime: 'model',
                    streamChannel: 'chat:stream',
                    memoryReviewId: prep3.data.reviewId,
                    messages: [{ id: msg3, role: 'user', parts: [{ type: 'text', text: 'Trigger 302' }] }],
                },
                new AbortController().signal,
            );
        });
        await drain(redirStream);
        expect(redirectServer.requests).toHaveLength(0);
    });
});
