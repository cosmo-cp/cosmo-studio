'use client';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type {
    WorkspaceMemoryBody,
    WorkspaceMemoryChange,
    WorkspaceMemoryDetail,
    WorkspaceMemoryKind,
    WorkspaceMemoryPrepareWriteResponse,
} from 'core/types/workspace-memory';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
    formatWorkspaceMemoryFailure,
    useCancelMemoryHandleMutation,
    useCommitMemoryWriteMutation,
    usePrepareMemoryWriteMutation,
} from '../workspace-memory-api';
import { createEmptyBody, MEMORY_KIND_LABELS, MemoryBodyFields } from './memory-body-fields';

export type MemoryEntryDialogMode =
    | { mode: 'create'; initialKind?: WorkspaceMemoryKind }
    | { mode: 'edit'; entry: WorkspaceMemoryDetail }
    | { mode: 'replace'; entry: WorkspaceMemoryDetail };

interface MemoryEntryDialogProps {
    open: boolean;
    workspaceId: string;
    dialogMode: MemoryEntryDialogMode;
    onOpenChange: (open: boolean) => void;
    onSaved?: (entryId?: string) => void;
}

function buildCompactBody(kind: WorkspaceMemoryKind, body: WorkspaceMemoryBody): WorkspaceMemoryBody {
    const cleaned: Record<string, string> = {};
    for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
        if (typeof value === 'string' && value.trim().length > 0) {
            cleaned[key] = value.trim();
        }
    }
    if (kind === 'decision' && !cleaned.statement) {
        cleaned.statement = '';
    }
    if (kind === 'knowledge' && !cleaned.text) {
        cleaned.text = '';
    }
    return cleaned as unknown as WorkspaceMemoryBody;
}

/**
 * Two-step reviewed create, edit, and decision-replacement dialog backed by single-use write tickets.
 */
export function MemoryEntryDialog({ open, workspaceId, dialogMode, onOpenChange, onSaved }: MemoryEntryDialogProps) {
    const [prepareWrite, { isLoading: isPreparing }] = usePrepareMemoryWriteMutation();
    const [commitWrite, { isLoading: isCommitting }] = useCommitMemoryWriteMutation();
    const [cancelHandle] = useCancelMemoryHandleMutation();

    const [kind, setKind] = useState<WorkspaceMemoryKind>('knowledge');
    const [title, setTitle] = useState('');
    const [body, setBody] = useState<WorkspaceMemoryBody>(createEmptyBody('knowledge'));
    const [requestId, setRequestId] = useState('');
    const [entryId, setEntryId] = useState('');
    const [review, setReview] = useState<WorkspaceMemoryPrepareWriteResponse | null>(null);
    const [pendingChange, setPendingChange] = useState<WorkspaceMemoryChange | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    useEffect(() => {
        if (!open) {
            return;
        }
        setErrorMessage(null);
        setReview(null);
        setPendingChange(null);
        setRequestId(crypto.randomUUID());

        if (dialogMode.mode === 'create') {
            const initialKind = dialogMode.initialKind ?? 'knowledge';
            setKind(initialKind);
            setTitle('');
            setBody(createEmptyBody(initialKind));
            setEntryId(crypto.randomUUID());
        } else if (dialogMode.mode === 'edit') {
            setKind(dialogMode.entry.kind);
            setTitle(dialogMode.entry.title);
            setBody({ ...dialogMode.entry.body });
            setEntryId(dialogMode.entry.id);
        } else {
            setKind('decision');
            setTitle('');
            setBody(createEmptyBody('decision'));
            setEntryId(crypto.randomUUID());
        }
    }, [open, dialogMode]);

    const handleClose = () => {
        if (review) {
            void cancelHandle({ handle: review.ticket });
        }
        setReview(null);
        setPendingChange(null);
        onOpenChange(false);
    };

    const buildChange = (): WorkspaceMemoryChange => {
        const trimmedTitle = title.trim();
        const compacted = buildCompactBody(kind, body);

        if (dialogMode.mode === 'create') {
            return {
                action: 'create',
                entryId: entryId,
                kind: kind,
                title: trimmedTitle,
                body: compacted,
            };
        }
        if (dialogMode.mode === 'edit') {
            return {
                action: 'edit',
                entryId: dialogMode.entry.id,
                expectedVersion: dialogMode.entry.version,
                title: trimmedTitle,
                body: compacted,
            };
        }
        return {
            action: 'replace',
            entryId: dialogMode.entry.id,
            expectedVersion: dialogMode.entry.version,
            successorId: entryId,
            title: trimmedTitle,
            body: compacted,
        };
    };

    const handlePrepare = async () => {
        setErrorMessage(null);
        if (!title.trim()) {
            setErrorMessage('Title is required.');
            return;
        }
        const change = buildChange();
        const result = await prepareWrite({
            workspaceId: workspaceId,
            requestId: requestId,
            change: change,
        });
        if ('error' in result) {
            setErrorMessage(result.error);
            return;
        }
        if (!result.data.ok) {
            setErrorMessage(formatWorkspaceMemoryFailure(result.data));
            return;
        }
        setPendingChange(change);
        setReview(result.data.data);
    };

    const handleCommit = async () => {
        if (!review || !pendingChange) {
            return;
        }
        setErrorMessage(null);
        const result = await commitWrite({
            workspaceId: workspaceId,
            requestId: requestId,
            ticket: review.ticket,
            change: pendingChange,
        });
        if ('error' in result) {
            setErrorMessage(result.error);
            return;
        }
        if (!result.data.ok) {
            setErrorMessage(formatWorkspaceMemoryFailure(result.data));
            if (result.data.code === 'REVIEW_STALE' || result.data.code === 'CONFLICT') {
                setReview(null);
                setPendingChange(null);
            }
            return;
        }
        const savedId = result.data.data.entryId;
        setReview(null);
        setPendingChange(null);
        onOpenChange(false);
        onSaved?.(savedId);
    };

    const heading =
        dialogMode.mode === 'create'
            ? 'New memory entry'
            : dialogMode.mode === 'edit'
              ? `Edit ${MEMORY_KIND_LABELS[dialogMode.entry.kind].toLowerCase()}`
              : 'Replace decision';

    const description =
        dialogMode.mode === 'replace'
            ? `Supersedes "${dialogMode.entry.title}" atomically with a new active decision.`
            : 'All writes are secret-scanned and reviewed before saving to your local database.';

    return (
        <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) handleClose();
            }}
        >
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
                <DialogHeader>
                    <DialogTitle>{heading}</DialogTitle>
                    <DialogDescription>{description}</DialogDescription>
                </DialogHeader>

                {errorMessage && (
                    <Alert variant="destructive" role="alert">
                        <AlertCircle className="size-4" aria-hidden="true" />
                        <AlertDescription>{errorMessage}</AlertDescription>
                    </Alert>
                )}

                {!review ? (
                    <div className="space-y-4">
                        {dialogMode.mode === 'create' && (
                            <div className="space-y-1.5">
                                <Label htmlFor="memory-entry-kind" className="text-xs font-medium">
                                    Kind
                                </Label>
                                <Select
                                    value={kind}
                                    onValueChange={(value) => {
                                        const nextKind = value as WorkspaceMemoryKind;
                                        setKind(nextKind);
                                        setBody(createEmptyBody(nextKind));
                                    }}
                                >
                                    <SelectTrigger id="memory-entry-kind" className="w-full">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="knowledge">Knowledge</SelectItem>
                                        <SelectItem value="decision">Decision</SelectItem>
                                        <SelectItem value="brief">Brief</SelectItem>
                                        <SelectItem value="handover">Handover</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                        )}

                        <div className="space-y-1.5">
                            <Label htmlFor="memory-entry-title" className="text-xs font-medium">
                                Title <span className="text-destructive">*</span>
                            </Label>
                            <Input
                                id="memory-entry-title"
                                value={title}
                                onChange={(e) => {
                                    setTitle(e.target.value);
                                }}
                                placeholder="Concise summary title"
                                maxLength={160}
                                required
                            />
                        </div>

                        <MemoryBodyFields
                            kind={kind}
                            body={body}
                            onChange={setBody}
                            disabled={isPreparing}
                            idPrefix="memory-entry"
                        />
                    </div>
                ) : (
                    <div className="space-y-3 rounded-lg border bg-muted/30 p-4 text-sm">
                        <div className="flex items-center gap-2 font-medium">
                            <CheckCircle2
                                className="size-4 text-emerald-600 dark:text-emerald-400"
                                aria-hidden="true"
                            />
                            <span>Ready to commit ({review.operation})</span>
                        </div>
                        <dl className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
                            <div>
                                <dt className="font-medium text-foreground">Revision</dt>
                                <dd>{review.revision}</dd>
                            </div>
                            <div>
                                <dt className="font-medium text-foreground">Affected entries</dt>
                                <dd>{review.affectedCount}</dd>
                            </div>
                        </dl>
                        {review.nextLatestHandover && (
                            <p className="text-xs text-muted-foreground">
                                Next latest handover:{' '}
                                <span className="font-medium text-foreground">{review.nextLatestHandover.title}</span>
                            </p>
                        )}
                        {review.warnings.length > 0 && (
                            <Alert>
                                <AlertCircle className="size-4" aria-hidden="true" />
                                <AlertDescription>
                                    <ul className="list-disc pl-4 text-xs">
                                        {review.warnings.map((warning) => {
                                            return <li key={warning}>{warning}</li>;
                                        })}
                                    </ul>
                                </AlertDescription>
                            </Alert>
                        )}
                    </div>
                )}

                <DialogFooter className="gap-2">
                    <Button type="button" variant="ghost" onClick={handleClose} disabled={isCommitting}>
                        Cancel
                    </Button>
                    {!review ? (
                        <Button
                            type="button"
                            onClick={() => {
                                return void handlePrepare();
                            }}
                            disabled={isPreparing}
                        >
                            {isPreparing && <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />}
                            Review change
                        </Button>
                    ) : (
                        <>
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => {
                                    void cancelHandle({ handle: review.ticket });
                                    setReview(null);
                                    setPendingChange(null);
                                }}
                                disabled={isCommitting}
                            >
                                Back to edit
                            </Button>
                            <Button
                                type="button"
                                onClick={() => {
                                    return void handleCommit();
                                }}
                                disabled={isCommitting}
                            >
                                {isCommitting && <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />}
                                Confirm &amp; save
                            </Button>
                        </>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
