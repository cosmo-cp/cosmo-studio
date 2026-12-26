import { StoreProvider } from '@/app/store-provider';
import WorkspaceMemoryPage from '@/app/(main)/workspace-memory/page';
import { createMockAppDataSource } from '@/test/mock-app-data-source';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type {
    WorkspaceMemoryDetail,
    WorkspaceMemoryOverviewResponse,
    WorkspaceMemoryPrepareTurnResponse,
    WorkspaceMemorySummary,
} from 'core/types/workspace-memory';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    MemoryCaptureDialog,
    MemoryDraftDialog,
    MemoryTurnReviewDialog,
    WorkspaceMemoryPanel,
    formatWorkspaceMemoryFailure,
    redeemHttpWorkspaceMemoryExport,
    useWorkspaceMemoryState,
} from '../index';

const sampleSummary: WorkspaceMemorySummary = {
    id: 'entry-1',
    kind: 'brief',
    status: 'active',
    title: 'Alpha Project Brief',
    origin: 'manual',
    version: 1,
    sequence: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
};

const sampleDetail: WorkspaceMemoryDetail = {
    ...sampleSummary,
    body: { overview: 'Core architecture and invariants.' },
    sources: [
        {
            ordinal: 0,
            kind: 'chat_message',
            availability: 'unavailable',
            unavailableReason: 'deleted',
            capturedAt: '2026-12-01T00:00:00.000Z',
        },
    ],
};

const sampleOverview: WorkspaceMemoryOverviewResponse = {
    revision: 3,
    epoch: 'epoch-1',
    reachable: true,
    activeBrief: sampleSummary,
    latestHandover: null,
    recentDecisions: [],
    entryCount: 1,
    taskAttention: { available: false },
    previewEnabled: false,
    supportedActions: ['create', 'edit', 'export'],
};

function renderWithMockBackend(ui: React.ReactElement, overrides: Parameters<typeof createMockAppDataSource>[0] = {}) {
    const mock = createMockAppDataSource(overrides);
    return {
        mock: mock,
        ...render(<StoreProvider appDataSource={mock}>{ui}</StoreProvider>),
    };
}

describe('Workspace Memory renderer feature', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('formats structured failures clearly for users', () => {
        expect(
            formatWorkspaceMemoryFailure({
                ok: false,
                code: 'SECRET_DETECTED',
                message: 'secret',
                field: 'body.text',
                retryable: false,
            }),
        ).toContain('body.text');
        expect(
            formatWorkspaceMemoryFailure({
                ok: false,
                code: 'CONFLICT',
                message: 'conflict',
                retryable: true,
            }),
        ).toMatch(/changed elsewhere/i);
        expect(
            formatWorkspaceMemoryFailure({
                ok: false,
                code: 'EXPORT_INTERRUPTED',
                message: 'interrupted',
                retryable: true,
            }),
        ).toMatch(/no memory entries were removed/i);
    });

    it('invalidates stale generation tokens when switching workspaces', () => {
        const { result, rerender } = renderHook(
            ({ workspaceId }: { workspaceId: string }) => {
                return useWorkspaceMemoryState(workspaceId);
            },
            { initialProps: { workspaceId: 'ws-a' } },
        );

        const tokenA = result.current.captureGeneration();
        expect(result.current.isCurrentGeneration(tokenA)).toBe(true);

        rerender({ workspaceId: 'ws-b' });
        expect(result.current.isCurrentGeneration(tokenA)).toBe(false);
        const tokenB = result.current.captureGeneration();
        expect(result.current.isCurrentGeneration(tokenB)).toBe(true);
    });

    it('hides memory content when the experimental flag is disabled', async () => {
        const overviewSpy = vi.fn().mockResolvedValue({ ok: true, data: sampleOverview });
        renderWithMockBackend(<WorkspaceMemoryPage />, {
            user: {
                evaluateExperimentalFlags: async () => {
                    return { tasks: true, workflow: true, workspaceMemory: false };
                },
            },
            workspaceMemory: { overview: overviewSpy },
        });

        await waitFor(() => {
            expect(screen.getByText(/Workspace Memory is disabled/i)).toBeInTheDocument();
        });
        expect(overviewSpy).not.toHaveBeenCalled();
    });

    it('renders overview, list, detail, unavailable source badge, and runs HTTP export redeem', async () => {
        const prepareExport = vi.fn().mockResolvedValue({
            ok: true,
            data: {
                exportId: 'exp-1',
                revision: 3,
                itemCount: 1,
                proposedFilename: 'alpha-memory.md',
                expiresAt: '2026-12-26T12:00:00.000Z',
                scope: 'all',
            },
        });
        const deliverExport = vi.fn().mockResolvedValue({
            ok: true,
            data: {
                mode: 'http',
                status: 'ready',
                downloadToken: 'tok-123',
                filename: 'alpha-memory.md',
                expiresAt: '2026-12-26T12:00:00.000Z',
            },
        });

        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            new Response('# Alpha Memory', {
                status: 200,
                headers: { 'Content-Type': 'text/markdown' },
            }),
        );
        const createObjectUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-url');
        const revokeObjectUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {
            return undefined;
        });

        renderWithMockBackend(<WorkspaceMemoryPanel workspaceId="ws-1" workspaceName="Alpha" />, {
            workspaceMemory: {
                overview: async () => {
                    return { ok: true, data: sampleOverview };
                },
                list: async () => {
                    return { ok: true, data: { revision: 3, items: [sampleSummary] } };
                },
                detail: async () => {
                    return { ok: true, data: { revision: 3, entry: sampleDetail } };
                },
                prepareExport: prepareExport,
                deliverExport: deliverExport,
            },
        });

        await waitFor(() => {
            expect(screen.getAllByText('Alpha Project Brief').length).toBeGreaterThanOrEqual(1);
        });
        expect(screen.getByText(/Task attention unavailable/i)).toBeInTheDocument();

        fireEvent.click(screen.getAllByRole('button', { name: /Alpha Project Brief/i })[0]);
        await waitFor(() => {
            expect(screen.getByText('Core architecture and invariants.')).toBeInTheDocument();
        });
        expect(screen.getByText(/Unavailable \(deleted\)/i)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /Export all/i }));
        await waitFor(() => {
            expect(fetchSpy).toHaveBeenCalledWith(
                '/api/workspace-memory/export/redeem',
                expect.objectContaining({
                    method: 'POST',
                    body: JSON.stringify({ downloadToken: 'tok-123' }),
                }),
            );
        });
        expect(createObjectUrl).toHaveBeenCalled();
        expect(revokeObjectUrl).toHaveBeenCalled();
    });

    it('requires explicit confirmation before reviewing an unassigned capture', async () => {
        const prepareWrite = vi.fn().mockResolvedValue({
            ok: true,
            data: {
                ticket: 't-1',
                expiresAt: '2026-12-26T12:00:00.000Z',
                operation: 'create',
                revision: 4,
                epoch: 'epoch-1',
                affectedCount: 1,
                warnings: [],
                nextLatestHandover: null,
                canonicalDigest: 'digest',
            },
        });

        renderWithMockBackend(
            <MemoryCaptureDialog
                open={true}
                workspaceId="ws-1"
                chatId="chat-1"
                messageId="msg-1"
                onOpenChange={vi.fn()}
            />,
            {
                workspaceMemory: {
                    capture: async () => {
                        return {
                            ok: true,
                            data: {
                                captureId: 'cap-1',
                                expiresAt: '2026-12-26T12:00:00.000Z',
                                candidateText: 'Remember this invariant.',
                                sourceLabel: 'Assistant message',
                                requiresTargetConfirmation: true,
                                role: 'assistant',
                            },
                        };
                    },
                    prepareWrite: prepareWrite,
                },
            },
        );

        await waitFor(() => {
            expect(screen.getByText(/unassigned chat/i)).toBeInTheDocument();
        });

        const reviewBtn = screen.getByRole('button', { name: /Review capture/i });
        expect(reviewBtn).toBeDisabled();

        fireEvent.change(screen.getByLabelText(/Title/i), { target: { value: 'Captured invariant' } });
        fireEvent.click(screen.getByRole('checkbox'));
        expect(reviewBtn).toBeEnabled();

        fireEvent.click(reviewBtn);
        await waitFor(() => {
            expect(prepareWrite).toHaveBeenCalledTimes(1);
        });
    });

    it('dismisses AI drafts without saving and exposes manual fallback on failure', async () => {
        const commitSpy = vi.fn();
        const cancelSpy = vi.fn().mockResolvedValue({ ok: true, data: { status: 'cancelled' } });
        const fallbackSpy = vi.fn();

        const { unmount } = renderWithMockBackend(
            <MemoryDraftDialog
                open={true}
                workspaceId="ws-1"
                kind="handover"
                modelIdentifier="ollama:llama3"
                sources={[{ chatId: 'c-1', messageId: 'm-1' }]}
                onOpenChange={vi.fn()}
                onFallbackManual={fallbackSpy}
            />,
            {
                workspaceMemory: {
                    prepareDraft: async () => {
                        return {
                            ok: true,
                            data: {
                                reviewId: 'rev-draft-1',
                                expiresAt: '2026-12-26T12:00:00.000Z',
                                kind: 'handover',
                                providerDisplayName: 'Ollama',
                                modelIdentifier: 'ollama:llama3',
                                endpointIdentity: '127.0.0.1:11434',
                                destinationClass: 'local',
                                sourceExcerpts: [
                                    { chatId: 'c-1', messageId: 'm-1', role: 'user', text: 'Done step 1.' },
                                ],
                                omissions: [],
                                warnings: [],
                                estimatedInputTokens: 40,
                                maxInputTokens: 4000,
                            },
                        };
                    },
                    generateDraft: async () => {
                        return { ok: false, code: 'TIMEOUT', message: 'Timed out waiting for model.', retryable: true };
                    },
                    commit: commitSpy,
                    cancel: cancelSpy,
                },
            },
        );

        await waitFor(() => {
            expect(screen.getByText('Local model')).toBeInTheDocument();
        });
        expect(screen.getByText('Done step 1.')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /Generate draft/i }));
        await waitFor(() => {
            expect(screen.getByText(/Timed out waiting for model/i)).toBeInTheDocument();
        });

        fireEvent.click(screen.getByRole('button', { name: /Write manually/i }));
        expect(fallbackSpy).toHaveBeenCalledWith('handover');
        expect(commitSpy).not.toHaveBeenCalled();
        expect(cancelSpy).toHaveBeenCalledWith({ handle: 'rev-draft-1' });
        unmount();
    });

    it('supports Approve, Start fresh, and unsupported gating in MemoryTurnReviewDialog', () => {
        const onApprove = vi.fn();
        const onStartFresh = vi.fn();
        const onCancel = vi.fn();

        const review: WorkspaceMemoryPrepareTurnResponse = {
            reviewId: 'turn-rev-1',
            expiresAt: '2026-12-26T12:00:00.000Z',
            revision: 3,
            epoch: 'epoch-1',
            providerDisplayName: 'OpenAI',
            endpointIdentity: 'api.openai.com',
            modelIdentifier: 'openai:gpt-5',
            destinationClass: 'remote',
            warnings: ['Remote destination selected.'],
            referenceBlock: 'BEGIN REFERENCE\nBrief: Alpha\nEND REFERENCE',
            blockBytes: 42,
            estimatedTokens: 12,
            maxMemoryTokens: 1000,
            remainingTokens: 988,
            included: [{ id: 'e-1', kind: 'brief', title: 'Alpha Brief', version: 1 }],
            omitted: [{ id: 'e-2', title: 'Old Note', reason: 'budget_exceeded' }],
            toolFreeDisclosed: true,
            supported: true,
        };

        const { rerender } = render(
            <MemoryTurnReviewDialog
                open={true}
                review={review}
                onApprove={onApprove}
                onStartFresh={onStartFresh}
                onCancel={onCancel}
            />,
        );

        expect(screen.getByText('Remote provider')).toBeInTheDocument();
        expect(screen.getByText(/BEGIN REFERENCE/)).toBeInTheDocument();
        expect(screen.getByText(/Tool-free turn/i)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /Start fresh/i }));
        expect(onStartFresh).toHaveBeenCalledWith('turn-rev-1');

        fireEvent.click(screen.getByRole('button', { name: /Approve & send/i }));
        expect(onApprove).toHaveBeenCalledWith('turn-rev-1');

        rerender(
            <MemoryTurnReviewDialog
                open={true}
                review={{ ...review, supported: false, unsupportedReason: 'Tools are active.' }}
                onApprove={onApprove}
                onStartFresh={onStartFresh}
                onCancel={onCancel}
            />,
        );
        expect(screen.getByRole('button', { name: /Approve & send/i })).toBeDisabled();
        expect(screen.getByText('Tools are active.')).toBeInTheDocument();
    });

    it('rejects failed HTTP export redemptions cleanly', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            new Response(JSON.stringify({ error: 'Token expired.' }), {
                status: 404,
                headers: { 'Content-Type': 'application/json' },
            }),
        );

        await act(async () => {
            await expect(redeemHttpWorkspaceMemoryExport('expired-token', 'out.md')).rejects.toThrow('Token expired.');
        });
    });
});
