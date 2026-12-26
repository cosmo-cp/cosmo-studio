import { GuardrailsService } from 'core/services/GuardrailsService';
import { ChatService } from 'core/services/ChatService';
import { WorkspaceMemoryService } from 'core/services/WorkspaceMemoryService';
import {
    buildMemoryReferenceBlock,
    computeMemoryTokenBudget,
    estimateConservativeTokens,
} from 'core/services/workspace-memory/selection';
import { normalizeLineEndings } from 'core/services/workspace-memory/validation';
import { CORETYPES } from 'core/types/types';
import {
    WorkspaceMemoryError,
    type WorkspaceMemoryApiResult,
    type WorkspaceMemoryPrepareTurnRequest,
    type WorkspaceMemoryPrepareTurnResponse,
    type WorkspaceMemorySelectionRef,
    type WorkspaceSnapshot,
} from 'core/types/workspace-memory';
import { inject, injectable } from 'inversify';
import { TYPES } from '../../types';
import { computeTurnRequestDigest, ModelTurnPreparation, type EffectiveModelResolution } from '../ModelTurnPreparation';
import { MemoryApplicationService } from './MemoryApplicationService';
import { ReviewRegistry } from './ReviewRegistry';
import { WorkspaceMemoryDispatchGate } from './WorkspaceMemoryDispatchGate';

export interface TurnReviewPayload {
    chatId: string;
    userMessageId: string;
    epoch: string;
    revision: number;
    mode: 'new' | 'continue';
    preferredHandoverId?: string;
    selection: WorkspaceMemorySelectionRef[];
    normalizedPrompt: string;
    blockDigest: string;
    requestDigest: string;
    modelIdentifier: string;
    providerRevision: string;
    endpointIdentity: string;
    destinationClass: 'local' | 'remote' | 'unknown';
    guardrailPolicyDigest: string;
    personaId: string | null;
    reasoningEffort: 'low' | 'medium' | 'high' | null;
}

export interface AuthorizedTurnContext {
    workspaceId: string;
    epoch: string;
    revision: number;
    referenceBlock: string;
    blockDigest: string;
    includedCount: number;
    destinationClass: 'local' | 'remote' | 'unknown';
    endpointIdentity: string;
    resolution: EffectiveModelResolution;
    isRetry: boolean;
    existingSnapshot?: WorkspaceSnapshot;
    consume: () => void;
    release: () => void;
}

function toFailure<T>(error: unknown): WorkspaceMemoryApiResult<T> {
    if (error instanceof WorkspaceMemoryError) {
        return error.toFailure();
    }
    return {
        ok: false,
        code: 'STORAGE_FAILED',
        message: 'Could not prepare memory context review.',
        retryable: false,
    };
}

/**
 * Owns pre-send context review preparation and final dispatch-boundary authorization
 * for tool-free first text turns and exact failed first-turn retries (WM-06, WM-10).
 */
@injectable()
export class TurnReviewService {
    constructor(
        @inject(CORETYPES.WorkspaceMemoryService)
        private readonly memoryService: WorkspaceMemoryService,
        @inject(CORETYPES.ChatService)
        private readonly chatService: ChatService,
        @inject(CORETYPES.GuardrailsService)
        private readonly guardrailsService: GuardrailsService,
        @inject(TYPES.ModelTurnPreparation)
        private readonly turnPreparation: ModelTurnPreparation,
        @inject(TYPES.WorkspaceMemoryReviewRegistry)
        private readonly reviewRegistry: ReviewRegistry,
        @inject(TYPES.WorkspaceMemoryDispatchGate)
        private readonly dispatchGate: WorkspaceMemoryDispatchGate,
        @inject(TYPES.MemoryApplicationService)
        private readonly appService: MemoryApplicationService,
    ) {}

    /**
     * Builds an exact, budgeted context block preview and issues a single-use 5-minute approval handle.
     */
    public async prepareTurn(
        input: WorkspaceMemoryPrepareTurnRequest,
        callerId: string,
    ): Promise<WorkspaceMemoryApiResult<WorkspaceMemoryPrepareTurnResponse>> {
        try {
            if (!(await this.appService.isPreviewEnabled())) {
                throw new WorkspaceMemoryError(
                    'POLICY_BLOCKED',
                    'Workspace Memory preview is disabled. Enable it in Settings or Start fresh.',
                );
            }

            const chatRecord = await this.chatService.getChatById(input.chatId);
            if (!chatRecord) {
                throw new WorkspaceMemoryError('UNAVAILABLE', 'Conversation is unavailable.');
            }
            if (chatRecord.workspaceId && chatRecord.workspaceId !== input.workspaceId) {
                throw new WorkspaceMemoryError('UNAVAILABLE', 'Conversation belongs to a different workspace.');
            }

            const existingMessages = chatRecord.messages ?? [];
            if (existingMessages.length > 0) {
                // Allow only an exact retry of a failed first user turn (no assistant reply yet).
                const isExactRetry =
                    existingMessages.length === 1 &&
                    existingMessages[0].role === 'user' &&
                    existingMessages[0].id === input.userMessageId;
                if (!isExactRetry) {
                    throw new WorkspaceMemoryError(
                        'UNSUPPORTED',
                        'Memory-assisted context is available only on the first text turn of a new conversation.',
                    );
                }
            }

            // Explicit empty selection routes cleanly to ordinary Start fresh chat.
            if (input.selection !== undefined && input.selection.length === 0) {
                throw new WorkspaceMemoryError(
                    'INVALID_INPUT',
                    'Select at least one memory entry or use Start fresh.',
                    { field: 'selection' },
                );
            }

            const resolution = await this.turnPreparation.resolveEffectiveTurn({
                modelIdentifier: input.modelIdentifier,
                personaId: input.personaId,
                reasoningEffort: input.reasoningEffort,
            });

            if (!resolution.qualified) {
                throw new WorkspaceMemoryError(
                    'UNSUPPORTED',
                    resolution.unqualifiedReason ?? 'Selected provider is not qualified for memory-assisted turns.',
                );
            }

            const normalizedPrompt = normalizeLineEndings(input.text).trim();
            if (!normalizedPrompt) {
                throw new WorkspaceMemoryError('INVALID_INPUT', 'Prompt text is required.', { field: 'text' });
            }

            const sanitizedPrompt = await this.guardrailsService.sanitizeInput(normalizedPrompt);
            if (sanitizedPrompt !== normalizedPrompt) {
                throw new WorkspaceMemoryError(
                    'POLICY_BLOCKED',
                    'Prompt was modified or blocked by guardrails. Edit the prompt and review again.',
                );
            }

            const entryIds = input.selection?.map((sel) => {
                return sel.entryId;
            });
            const contextSnapshot = await this.memoryService.listDetailsForContext(input.workspaceId, entryIds);
            if (!contextSnapshot) {
                throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace is unavailable.');
            }

            // Reject stale explicit version pins immediately.
            if (input.selection) {
                const byId = new Map(
                    contextSnapshot.entries.map((entry) => {
                        return [entry.id, entry];
                    }),
                );
                for (const sel of input.selection) {
                    const current = byId.get(sel.entryId);
                    if (current && current.version !== sel.version) {
                        throw new WorkspaceMemoryError(
                            'REVIEW_STALE',
                            `Entry "${current.title}" changed version. Reload selection and review again.`,
                            { currentRevision: contextSnapshot.revision },
                        );
                    }
                }
            }

            const budget = computeMemoryTokenBudget({
                verifiedContextWindow: resolution.verifiedContextWindow,
                outputReservation: resolution.outputReservation,
                personaTokens: estimateConservativeTokens(resolution.instructions),
                historyTokens: 0,
                userInputTokens: estimateConservativeTokens(sanitizedPrompt),
                toolSchemaTokens: 0,
            });

            const warnings: string[] = [
                'Memory-assisted turns run tool-free for this first message only. Memory text is not saved into chat history.',
            ];
            if (resolution.destinationClass === 'remote') {
                warnings.push('Selected memory context will be transmitted to an external provider.');
            } else if (resolution.destinationClass === 'unknown') {
                warnings.push('Endpoint classification is unknown; treat this destination as potentially external.');
            }
            if (!budget.supported) {
                warnings.push(
                    budget.unsupportedReason === 'unknown_context_window'
                        ? 'Model context window is unverified (schema default is insufficient). Configure a verified limit or Start fresh.'
                        : 'Remaining model capacity is insufficient for memory context.',
                );
            }

            const blockResult = buildMemoryReferenceBlock(contextSnapshot.entries, {
                mode: input.mode,
                preferredHandoverId: input.preferredHandoverId,
                explicitSelection: input.selection,
                budget: budget,
            });

            if (blockResult.included.length === 0) {
                throw new WorkspaceMemoryError(
                    budget.supported ? 'CAPACITY' : 'UNSUPPORTED',
                    budget.supported
                        ? 'No selected entries fit within the memory budget. Remove items or Start fresh.'
                        : 'Model capacity cannot be verified for memory-assisted turns.',
                );
            }

            // Re-run guardrails over the assembled reference block so redacted output matches preview exactly.
            const blockEval = await this.guardrailsService.evaluateText(blockResult.block, 'user');
            if (blockEval.blocked || !blockEval.passed) {
                throw new WorkspaceMemoryError(
                    'POLICY_BLOCKED',
                    'Selected memory context was blocked by active guardrails policy.',
                );
            }
            if (blockEval.redacted) {
                warnings.push('Active guardrails would redact portions of the selected context before sending.');
            }

            const selectedRefs = blockResult.included.map((item) => {
                return { entryId: item.id, version: item.version };
            });

            const requestDigest = computeTurnRequestDigest({
                workspaceId: input.workspaceId,
                epoch: contextSnapshot.epoch,
                revision: contextSnapshot.revision,
                chatId: input.chatId,
                userMessageId: input.userMessageId,
                normalizedPrompt: sanitizedPrompt,
                personaId: resolution.persona?.id ?? null,
                instructions: resolution.instructions,
                modelIdentifier: resolution.modelIdentifier,
                providerRevision: resolution.providerRevision,
                endpointIdentity: resolution.endpointIdentity,
                destinationClass: resolution.destinationClass,
                reasoningEffort: resolution.reasoningEffort,
                guardrailPolicyDigest: resolution.guardrailPolicyDigest,
                blockDigest: blockResult.blockDigest,
                selectedEntries: blockResult.included.map((i) => {
                    return { id: i.id, version: i.version };
                }),
            });

            const review = this.reviewRegistry.issue<TurnReviewPayload>({
                purpose: 'turn',
                callerId: callerId,
                workspaceId: input.workspaceId,
                epoch: contextSnapshot.epoch,
                payload: {
                    chatId: input.chatId,
                    userMessageId: input.userMessageId,
                    epoch: contextSnapshot.epoch,
                    revision: contextSnapshot.revision,
                    mode: input.mode,
                    preferredHandoverId: input.preferredHandoverId,
                    selection: selectedRefs,
                    normalizedPrompt: sanitizedPrompt,
                    blockDigest: blockResult.blockDigest,
                    requestDigest: requestDigest,
                    modelIdentifier: resolution.modelIdentifier,
                    providerRevision: resolution.providerRevision,
                    endpointIdentity: resolution.endpointIdentity,
                    destinationClass: resolution.destinationClass,
                    guardrailPolicyDigest: resolution.guardrailPolicyDigest,
                    personaId: resolution.persona?.id ?? null,
                    reasoningEffort: resolution.reasoningEffort,
                },
            });

            return {
                ok: true,
                data: {
                    reviewId: review.handle,
                    expiresAt: new Date(review.expiresAt).toISOString(),
                    revision: contextSnapshot.revision,
                    epoch: contextSnapshot.epoch,
                    providerDisplayName: resolution.providerDisplayName,
                    endpointIdentity: resolution.endpointIdentity,
                    modelIdentifier: resolution.modelIdentifier,
                    destinationClass: resolution.destinationClass,
                    warnings: warnings,
                    referenceBlock: blockResult.block,
                    blockBytes: blockResult.blockBytes,
                    estimatedTokens: blockResult.estimatedTokens,
                    maxMemoryTokens: budget.maxMemoryTokens,
                    remainingTokens: budget.remainingTokens,
                    included: blockResult.included.map((item) => {
                        return {
                            id: item.id,
                            kind: item.kind,
                            title: item.title,
                            version: item.version,
                        };
                    }),
                    omitted: blockResult.omitted.map((item) => {
                        return {
                            id: item.id,
                            ...(item.kind ? { kind: item.kind } : {}),
                            ...(item.title ? { title: item.title } : {}),
                            ...(item.version !== undefined ? { version: item.version } : {}),
                            reason: item.reason,
                        };
                    }),
                    toolFreeDisclosed: true,
                    supported: budget.supported,
                    ...(budget.unsupportedReason ? { unsupportedReason: budget.unsupportedReason } : {}),
                },
            };
        } catch (error) {
            return toFailure(error);
        }
    }

    /**
     * Revalidates a turn approval handle at the dispatch boundary inside the per-workspace gate.
     * Rebuilds the exact reference block from storage and verifies every semantic field matches before authorizing send.
     */
    public async authorizeAtDispatch(input: {
        memoryReviewId: string;
        callerId: string;
        chatId: string;
        userMessageId: string;
        rawPromptText: string;
        modelIdentifier: string;
        personaId?: string;
        personaName?: string;
        reasoningEffort?: 'low' | 'medium' | 'high' | null;
        runtime: 'model' | 'agent';
        hasTools: boolean;
        hasAttachments: boolean;
        abortSignal: AbortSignal;
    }): Promise<AuthorizedTurnContext> {
        if (input.abortSignal.aborted) {
            throw new WorkspaceMemoryError('CANCELLED', 'Request was cancelled before dispatch.');
        }
        if (!(await this.appService.isPreviewEnabled())) {
            throw new WorkspaceMemoryError('POLICY_BLOCKED', 'Workspace Memory preview is disabled.');
        }
        if (input.runtime !== 'model') {
            throw new WorkspaceMemoryError('UNSUPPORTED', 'Memory-assisted turns cannot run on ACP agents.');
        }
        if (input.hasTools) {
            throw new WorkspaceMemoryError('UNSUPPORTED', 'Memory-assisted turns must be tool-free.');
        }
        if (input.hasAttachments) {
            throw new WorkspaceMemoryError('UNSUPPORTED', 'Memory-assisted turns do not support attachments in V1.');
        }

        const reserved = this.reviewRegistry.reserve<TurnReviewPayload>(input.memoryReviewId, 'turn', input.callerId);
        let authorized = false;

        try {
            return await this.dispatchGate.runExclusive(reserved.workspaceId, async () => {
                if (input.abortSignal.aborted) {
                    throw new WorkspaceMemoryError('CANCELLED', 'Request was cancelled before dispatch.');
                }

                const payload = reserved.payload;
                if (payload.chatId !== input.chatId || payload.userMessageId !== input.userMessageId) {
                    throw new WorkspaceMemoryError(
                        'REVIEW_STALE',
                        'Approval does not match this conversation or message ID.',
                    );
                }

                const chatRecord = await this.chatService.getChatById(input.chatId);
                if (!chatRecord) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Conversation is unavailable.');
                }
                if (chatRecord.workspaceId && chatRecord.workspaceId !== reserved.workspaceId) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Conversation workspace changed.');
                }

                const existingMessages = chatRecord.messages ?? [];
                let isRetry = false;
                let existingSnapshot: WorkspaceSnapshot | undefined;
                if (existingMessages.length > 0) {
                    const exactMatch =
                        existingMessages.length === 1 &&
                        existingMessages[0].role === 'user' &&
                        existingMessages[0].id === input.userMessageId;
                    if (!exactMatch) {
                        throw new WorkspaceMemoryError(
                            'UNSUPPORTED',
                            'Memory-assisted context applies only to the first text turn.',
                        );
                    }
                    isRetry = true;
                    const stored = await this.memoryService.getMessageForCapture(input.chatId, input.userMessageId);
                    existingSnapshot = stored?.workspaceSnapshot ?? undefined;
                }

                const resolution = await this.turnPreparation.resolveEffectiveTurn({
                    modelIdentifier: input.modelIdentifier,
                    personaId: input.personaId,
                    personaName: input.personaName,
                    reasoningEffort: input.reasoningEffort,
                });

                if (
                    !resolution.qualified ||
                    resolution.modelIdentifier !== payload.modelIdentifier ||
                    resolution.providerRevision !== payload.providerRevision ||
                    resolution.endpointIdentity !== payload.endpointIdentity ||
                    resolution.destinationClass !== payload.destinationClass ||
                    resolution.guardrailPolicyDigest !== payload.guardrailPolicyDigest ||
                    (resolution.persona?.id ?? null) !== payload.personaId ||
                    resolution.reasoningEffort !== payload.reasoningEffort
                ) {
                    throw new WorkspaceMemoryError(
                        'REVIEW_STALE',
                        'Model, destination, persona, or guardrails changed after review. Review again before sending.',
                    );
                }

                const sanitizedPrompt = await this.guardrailsService.sanitizeInput(
                    normalizeLineEndings(input.rawPromptText).trim(),
                );
                if (sanitizedPrompt !== payload.normalizedPrompt) {
                    throw new WorkspaceMemoryError(
                        'REVIEW_STALE',
                        'Prompt changed after review. Review again before sending.',
                    );
                }

                const contextSnapshot = await this.memoryService.listDetailsForContext(
                    reserved.workspaceId,
                    payload.selection.map((s) => {
                        return s.entryId;
                    }),
                );
                if (!contextSnapshot) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace is unavailable.');
                }
                if (contextSnapshot.epoch !== payload.epoch || contextSnapshot.revision !== payload.revision) {
                    throw new WorkspaceMemoryError(
                        'REVIEW_STALE',
                        'Workspace memory changed after review. Review again before sending.',
                        { currentRevision: contextSnapshot.revision },
                    );
                }

                const budget = computeMemoryTokenBudget({
                    verifiedContextWindow: resolution.verifiedContextWindow,
                    outputReservation: resolution.outputReservation,
                    personaTokens: estimateConservativeTokens(resolution.instructions),
                    historyTokens: 0,
                    userInputTokens: estimateConservativeTokens(sanitizedPrompt),
                    toolSchemaTokens: 0,
                });

                if (!budget.supported) {
                    throw new WorkspaceMemoryError('CAPACITY', 'Verified model capacity is no longer sufficient.');
                }

                const rebuilt = buildMemoryReferenceBlock(contextSnapshot.entries, {
                    mode: payload.mode,
                    preferredHandoverId: payload.preferredHandoverId,
                    explicitSelection: payload.selection,
                    budget: budget,
                });

                if (rebuilt.blockDigest !== payload.blockDigest || rebuilt.included.length === 0) {
                    throw new WorkspaceMemoryError(
                        'REVIEW_STALE',
                        'Memory reference block changed after review. Review again before sending.',
                    );
                }

                const recomputedDigest = computeTurnRequestDigest({
                    workspaceId: reserved.workspaceId,
                    epoch: contextSnapshot.epoch,
                    revision: contextSnapshot.revision,
                    chatId: input.chatId,
                    userMessageId: input.userMessageId,
                    normalizedPrompt: sanitizedPrompt,
                    personaId: resolution.persona?.id ?? null,
                    instructions: resolution.instructions,
                    modelIdentifier: resolution.modelIdentifier,
                    providerRevision: resolution.providerRevision,
                    endpointIdentity: resolution.endpointIdentity,
                    destinationClass: resolution.destinationClass,
                    reasoningEffort: resolution.reasoningEffort,
                    guardrailPolicyDigest: resolution.guardrailPolicyDigest,
                    blockDigest: rebuilt.blockDigest,
                    selectedEntries: rebuilt.included.map((i) => {
                        return { id: i.id, version: i.version };
                    }),
                });
                if (recomputedDigest !== payload.requestDigest) {
                    throw new WorkspaceMemoryError(
                        'REVIEW_STALE',
                        'Request digest mismatch at dispatch. Review again before sending.',
                    );
                }

                const blockEval = await this.guardrailsService.evaluateText(rebuilt.block, 'user');
                if (blockEval.blocked || !blockEval.passed || blockEval.redacted) {
                    throw new WorkspaceMemoryError(
                        'POLICY_BLOCKED',
                        'Guardrails altered or blocked the reviewed context at dispatch. Review again before sending.',
                    );
                }

                authorized = true;
                return {
                    workspaceId: reserved.workspaceId,
                    epoch: contextSnapshot.epoch,
                    revision: contextSnapshot.revision,
                    referenceBlock: rebuilt.block,
                    blockDigest: rebuilt.blockDigest,
                    includedCount: rebuilt.included.length,
                    destinationClass: resolution.destinationClass,
                    endpointIdentity: resolution.endpointIdentity,
                    resolution: resolution,
                    isRetry: isRetry,
                    existingSnapshot: existingSnapshot,
                    consume: () => {
                        this.reviewRegistry.consume(input.memoryReviewId, 'turn', input.callerId);
                    },
                    release: () => {
                        this.reviewRegistry.release(input.memoryReviewId, 'turn', input.callerId);
                    },
                };
            });
        } finally {
            if (!authorized) {
                this.reviewRegistry.release(input.memoryReviewId, 'turn', input.callerId);
            }
        }
    }
}
