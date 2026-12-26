import type {
    WorkspaceMemoryCancelApiResult,
    WorkspaceMemoryCancelRequest,
    WorkspaceMemoryCaptureApiResult,
    WorkspaceMemoryCaptureRequest,
    WorkspaceMemoryCommitApiResult,
    WorkspaceMemoryCommitRequest,
    WorkspaceMemoryDeliverExportApiResult,
    WorkspaceMemoryDeliverExportRequest,
    WorkspaceMemoryDetailApiResult,
    WorkspaceMemoryDetailRequest,
    WorkspaceMemoryFeatureStateResult,
    WorkspaceMemoryGenerateDraftApiResult,
    WorkspaceMemoryGenerateDraftRequest,
    WorkspaceMemoryListApiResult,
    WorkspaceMemoryListInput,
    WorkspaceMemoryOverviewApiResult,
    WorkspaceMemoryPrepareDraftApiResult,
    WorkspaceMemoryPrepareDraftRequest,
    WorkspaceMemoryPrepareExportApiResult,
    WorkspaceMemoryPrepareExportRequest,
    WorkspaceMemoryPrepareTurnApiResult,
    WorkspaceMemoryPrepareTurnRequest,
    WorkspaceMemoryPrepareWriteApiResult,
    WorkspaceMemoryPrepareWriteRequest,
    WorkspaceMemoryWorkspaceRequest,
} from 'core/types/workspace-memory';
import type { IpcMainInvokeEvent } from 'electron';
import { inject, injectable } from 'inversify';
import { z } from 'zod';
import { IpcController, IpcHandler } from '../ipc/Decorators';
import { DraftService } from '../services/workspace-memory/DraftService';
import { MemoryApplicationService } from '../services/workspace-memory/MemoryApplicationService';
import { TurnReviewService } from '../services/workspace-memory/TurnReviewService';
import { resolveWorkspaceMemoryCallerId } from '../services/workspace-memory/callerContext';
import { TYPES } from '../types';
import { Controller } from './Controller';

const kindSchema = z.enum(['brief', 'knowledge', 'decision', 'handover']);
const statusSchema = z.enum(['active', 'archived', 'superseded']);
const bodySchema = z.record(z.string(), z.string());

const workspaceIdSchema = z.strictObject({
    workspaceId: z.string().uuid(),
});

const listSchema = z.strictObject({
    workspaceId: z.string().uuid(),
    kind: kindSchema.optional(),
    status: statusSchema.optional(),
    query: z.string().max(128).optional(),
    cursor: z.string().min(1).max(1024).optional(),
    limit: z.number().int().min(1).max(50).optional(),
});

const detailSchema = z.strictObject({
    workspaceId: z.string().uuid(),
    entryId: z.string().uuid(),
});

const captureSchema = z.strictObject({
    workspaceId: z.string().uuid(),
    chatId: z.string().uuid(),
    messageId: z.string().uuid(),
    range: z
        .strictObject({
            start: z.number().int().min(0),
            end: z.number().int().min(1),
        })
        .optional(),
});

const changeSchema = z.discriminatedUnion('action', [
    z.strictObject({
        action: z.literal('create'),
        entryId: z.string().uuid(),
        kind: kindSchema,
        title: z.string().min(1).max(640),
        body: bodySchema,
        captureId: z.string().min(1).max(128).optional(),
        draftId: z.string().min(1).max(128).optional(),
        confirmedTarget: z.boolean().optional(),
    }),
    z.strictObject({
        action: z.literal('edit'),
        entryId: z.string().uuid(),
        expectedVersion: z.number().int().min(1),
        title: z.string().min(1).max(640),
        body: bodySchema,
        draftId: z.string().min(1).max(128).optional(),
    }),
    z.strictObject({
        action: z.literal('replace'),
        entryId: z.string().uuid(),
        expectedVersion: z.number().int().min(1),
        successorId: z.string().uuid(),
        title: z.string().min(1).max(640),
        body: bodySchema,
        captureId: z.string().min(1).max(128).optional(),
        confirmedTarget: z.boolean().optional(),
    }),
    z.strictObject({
        action: z.literal('archive'),
        entryId: z.string().uuid(),
        expectedVersion: z.number().int().min(1),
    }),
    z.strictObject({
        action: z.literal('restore'),
        entryId: z.string().uuid(),
        expectedVersion: z.number().int().min(1),
    }),
    z.strictObject({
        action: z.literal('delete'),
        entryId: z.string().uuid(),
        expectedVersion: z.number().int().min(1),
    }),
    z.strictObject({
        action: z.literal('clear'),
        expectedRevision: z.number().int().min(0),
    }),
    z.strictObject({
        action: z.literal('unregister'),
        expectedRevision: z.number().int().min(0),
    }),
    z.strictObject({
        action: z.literal('relocate'),
        expectedRevision: z.number().int().min(0),
        proposedPath: z.string().min(1).max(4096),
        choice: z.enum(['retain', 'clear']),
    }),
]);

const prepareWriteSchema = z.strictObject({
    workspaceId: z.string().uuid(),
    requestId: z.string().uuid(),
    change: changeSchema,
});

const commitSchema = z.strictObject({
    workspaceId: z.string().uuid(),
    requestId: z.string().uuid(),
    ticket: z.string().min(1).max(128),
    change: changeSchema,
});

const prepareExportSchema = z.strictObject({
    workspaceId: z.string().uuid(),
    entryId: z.string().uuid().optional(),
    expectedRevision: z.number().int().min(0),
});

const deliverExportSchema = z.strictObject({
    exportId: z.string().min(1).max(128),
});

const cancelSchema = z.strictObject({
    handle: z.string().min(1).max(128),
});

const draftSourceSchema = z.strictObject({
    chatId: z.string().uuid(),
    messageId: z.string().uuid(),
    range: z
        .strictObject({
            start: z.number().int().min(0),
            end: z.number().int().min(1),
        })
        .optional(),
});

const prepareDraftSchema = z.strictObject({
    workspaceId: z.string().uuid(),
    kind: z.enum(['brief', 'handover']),
    sources: z.array(draftSourceSchema).min(1).max(32),
    modelIdentifier: z.string().min(1).max(256),
    personaId: z.string().uuid().optional(),
});

const generateDraftSchema = z.strictObject({
    reviewId: z.string().min(1).max(128),
    operationId: z.string().uuid(),
});

const selectionRefSchema = z.strictObject({
    entryId: z.string().uuid(),
    version: z.number().int().min(1),
});

const prepareTurnSchema = z.strictObject({
    workspaceId: z.string().uuid(),
    chatId: z.string().uuid(),
    userMessageId: z.string().uuid(),
    text: z.string().min(1).max(65536),
    modelIdentifier: z.string().min(1).max(256),
    personaId: z.string().uuid().optional(),
    reasoningEffort: z.enum(['low', 'medium', 'high']).nullable().optional(),
    mode: z.enum(['new', 'continue']),
    preferredHandoverId: z.string().uuid().optional(),
    selection: z.array(selectionRefSchema).max(32).optional(),
});

@injectable()
@IpcController('workspaceMemory')
export class WorkspaceMemoryController implements Controller {
    constructor(
        @inject(TYPES.MemoryApplicationService)
        private readonly appService: MemoryApplicationService,
        @inject(TYPES.DraftService)
        private readonly draftService: DraftService,
        @inject(TYPES.TurnReviewService)
        private readonly turnReviewService: TurnReviewService,
    ) {}

    /** Returns Workspace Memory preview availability and Tasks flag status. @public */
    @IpcHandler('getFeatureState', z.tuple([]))
    public async getFeatureState(): Promise<WorkspaceMemoryFeatureStateResult> {
        return this.appService.getFeatureState();
    }

    /** Returns the workspace memory overview summary and live attention counts. @public */
    @IpcHandler('overview', z.tuple([workspaceIdSchema]))
    public async overview(input: WorkspaceMemoryWorkspaceRequest): Promise<WorkspaceMemoryOverviewApiResult> {
        return this.appService.overview(input.workspaceId);
    }

    /** Lists memory summaries using literal substring search and revision-bound pagination. @public */
    @IpcHandler('list', z.tuple([listSchema]))
    public async list(input: WorkspaceMemoryListInput): Promise<WorkspaceMemoryListApiResult> {
        return this.appService.list(input);
    }

    /** Returns full entry details with freshly resolved source availability. @public */
    @IpcHandler('detail', z.tuple([detailSchema]))
    public async detail(input: WorkspaceMemoryDetailRequest): Promise<WorkspaceMemoryDetailApiResult> {
        return this.appService.detail(input.workspaceId, input.entryId);
    }

    /** Prepares a reviewed capture preview from persisted visible message text. @public */
    @IpcHandler('capture', z.tuple([captureSchema]))
    public async capture(
        input: WorkspaceMemoryCaptureRequest,
        event?: IpcMainInvokeEvent,
    ): Promise<WorkspaceMemoryCaptureApiResult> {
        return this.appService.capture(input, resolveWorkspaceMemoryCallerId(event));
    }

    /** Validates a proposed memory or lifecycle mutation and issues a single-use ticket. @public */
    @IpcHandler('prepareWrite', z.tuple([prepareWriteSchema]))
    public async prepareWrite(
        input: WorkspaceMemoryPrepareWriteRequest,
        event?: IpcMainInvokeEvent,
    ): Promise<WorkspaceMemoryPrepareWriteApiResult> {
        return this.appService.prepareWrite(input, resolveWorkspaceMemoryCallerId(event));
    }

    /** Commits a reviewed write ticket atomically with receipt-based idempotency. @public */
    @IpcHandler('commit', z.tuple([commitSchema]))
    public async commit(
        input: WorkspaceMemoryCommitRequest,
        event?: IpcMainInvokeEvent,
    ): Promise<WorkspaceMemoryCommitApiResult> {
        return this.appService.commit(input, resolveWorkspaceMemoryCallerId(event));
    }

    /** Prepares a sanitized source-excerpt and destination preview before draft generation. @public */
    @IpcHandler('prepareDraft', z.tuple([prepareDraftSchema]))
    public async prepareDraft(
        input: WorkspaceMemoryPrepareDraftRequest,
        event?: IpcMainInvokeEvent,
    ): Promise<WorkspaceMemoryPrepareDraftApiResult> {
        return this.draftService.prepareDraft(input, resolveWorkspaceMemoryCallerId(event));
    }

    /** Executes a single tool-free AI-assisted draft generation against a reviewed destination. @public */
    @IpcHandler('generateDraft', z.tuple([generateDraftSchema]))
    public async generateDraft(
        input: WorkspaceMemoryGenerateDraftRequest,
        event?: IpcMainInvokeEvent,
    ): Promise<WorkspaceMemoryGenerateDraftApiResult> {
        return this.draftService.generate(input, resolveWorkspaceMemoryCallerId(event));
    }

    /** Prepares a budgeted, exact reference block preview for a tool-free first text turn. @public */
    @IpcHandler('prepareTurn', z.tuple([prepareTurnSchema]))
    public async prepareTurn(
        input: WorkspaceMemoryPrepareTurnRequest,
        event?: IpcMainInvokeEvent,
    ): Promise<WorkspaceMemoryPrepareTurnApiResult> {
        return this.turnReviewService.prepareTurn(input, resolveWorkspaceMemoryCallerId(event));
    }

    /** Prepares a revision-pinned Markdown export handle for one entry or the full collection. @public */
    @IpcHandler('prepareExport', z.tuple([prepareExportSchema]))
    public async prepareExport(
        input: WorkspaceMemoryPrepareExportRequest,
        event?: IpcMainInvokeEvent,
    ): Promise<WorkspaceMemoryPrepareExportApiResult> {
        return this.appService.prepareExport(input, resolveWorkspaceMemoryCallerId(event));
    }

    /** Delivers a prepared Markdown export through the active host sink. @public */
    @IpcHandler('deliverExport', z.tuple([deliverExportSchema]))
    public async deliverExport(
        input: WorkspaceMemoryDeliverExportRequest,
        event?: IpcMainInvokeEvent,
    ): Promise<WorkspaceMemoryDeliverExportApiResult> {
        return this.appService.deliverExport(input.exportId, resolveWorkspaceMemoryCallerId(event));
    }

    /** Cancels an active review handle, ticket, draft, export, or generation operation. @public */
    @IpcHandler('cancel', z.tuple([cancelSchema]))
    public async cancel(
        input: WorkspaceMemoryCancelRequest,
        event?: IpcMainInvokeEvent,
    ): Promise<WorkspaceMemoryCancelApiResult> {
        return this.appService.cancel(input.handle, resolveWorkspaceMemoryCallerId(event));
    }
}
