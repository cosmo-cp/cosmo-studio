'use client';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
    WorkspaceMemoryCaptureResponse,
    WorkspaceMemoryChange,
    WorkspaceMemoryKind,
    WorkspaceMemoryPrepareWriteResponse,
} from 'core/types/workspace-memory';
import { AlertCircle, Loader2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
    formatWorkspaceMemoryFailure,
    useCancelMemoryHandleMutation,
    useCaptureMemoryMutation,
    useCommitMemoryWriteMutation,
    usePrepareMemoryWriteMutation,
} from '../workspace-memory-api';
import { createEmptyBody, MemoryBodyFields } from './memory-body-fields';

interface MemoryCaptureDialogProps {
    open: boolean;
    workspaceId: string;
    chatId: string;
    messageId: string;
    range?: { start: number; end: number };
    onOpenChange: (open: boolean) => void;
    onSaved?: (entryId?: string) => void;
}

function seedBodyFromCapture(kind: WorkspaceMemoryKind, text: string): WorkspaceMemoryBody {
    if (kind === 'decision') {
        return { statement: text, rationale: '' };
    }
    if (kind === 'brief') {
        return { overview: text };
    }
    if (kind === 'handover') {
        return { completed: text };
    }
    return { text: text };
}

/**
 * Remember dialog that captures persisted visible message text, checks target confirmation, and commits via ticket.
 */
export function MemoryCaptureDialog({
    open,
    workspaceId,
    chatId,
    messageId,
    range,
    onOpenChange,
    onSaved,
}: MemoryCaptureDialogProps) {
    const [captureMemory, { isLoading: isCapturing }] = useCaptureMemoryMutation();
    const [prepareWrite, { isLoading: isPreparing }] = usePrepareMemoryWriteMutation();
    const [commitWrite, { isLoading: isCommitting }] = useCommitMemoryWriteMutation();
    const [cancelHandle] = useCancelMemoryHandleMutation();

    const generationRef = useRef(0);
    const [capture, setCapture] = useState<WorkspaceMemoryCaptureResponse | null>(null);
    const [kind, setKind] = useState<WorkspaceMemoryKind>('knowledge');
    const [title, setTitle] = useState('');
    const [body, setBody] = useState<WorkspaceMemoryBody>(createEmptyBody('knowledge'));
    const [confirmedTarget, setConfirmedTarget] = useState(false);
    const [requestId, setRequestId] = useState('');
    const [entryId, setEntryId] = useState('');
    const [review, setReview] = useState<WorkspaceMemoryPrepareWriteResponse | null>(null);
    const [pendingChange, setPendingChange] = useState<WorkspaceMemoryChange | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const captureMemoryRef = useRef(captureMemory);
    captureMemoryRef.current = captureMemory;
    const rangeStart = range?.start;
    const rangeEnd = range?.end;

    useEffect(() => {
        if (!open) {
            generationRef.current += 1;
            return;
        }
        const token = ++generationRef.current;
        setCapture(null);
        setReview(null);
        setPendingChange(null);
        setErrorMessage(null);
        setConfirmedTarget(false);
        setKind('knowledge');
        setTitle('');
        setBody(createEmptyBody('knowledge'));
        setRequestId(crypto.randomUUID());
        setEntryId(crypto.randomUUID());

        void captureMemoryRef
            .current({
                workspaceId: workspaceId,
                chatId: chatId,
                messageId: messageId,
                ...(rangeStart !== undefined && rangeEnd !== undefined
                    ? { range: { start: rangeStart, end: rangeEnd } }
                    : {}),
            })
            .then((result) => {
                if (token !== generationRef.current) return;
                if ('error' in result) {
                    setErrorMessage(result.error);
                    return;
                }
                if (!result.data.ok) {
                    setErrorMessage(formatWorkspaceMemoryFailure(result.data));
                    return;
                }
                setCapture(result.data.data);
                setBody(seedBodyFromCapture('knowledge', result.data.data.candidateText));
            });
    }, [open, workspaceId, chatId, messageId, rangeStart, rangeEnd]);

    const handleClose = () => {
        generationRef.current += 1;
        if (review) void cancelHandle({ handle: review.ticket });
        if (capture) void cancelHandle({ handle: capture.captureId });
        setReview(null);
        setPendingChange(null);
        onOpenChange(false);
    };

    const handlePrepare = async () => {
        if (!capture) return;
        setErrorMessage(null);
        if (!title.trim()) {
            setErrorMessage('Title is required.');
            return;
        }
        if (capture.requiresTargetConfirmation && !confirmedTarget) {
            setErrorMessage('Confirm the target workspace before saving this unassigned message.');
            return;
        }
        const change: WorkspaceMemoryChange = {
            action: 'create',
            entryId: entryId,
            kind: kind,
            title: title.trim(),
            body: body,
            captureId: capture.captureId,
            confirmedTarget: capture.requiresTargetConfirmation ? confirmedTarget : undefined,
        };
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
        if (!review || !pendingChange) return;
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

    const canReview = Boolean(capture) && (!capture?.requiresTargetConfirmation || confirmedTarget);

    return (
        <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) handleClose();
            }}
        >
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
                <DialogHeader>
                    <DialogTitle>Remember message</DialogTitle>
                    <DialogDescription>
                        Review and edit the captured text before saving it to workspace memory.
                    </DialogDescription>
                </DialogHeader>

                {errorMessage && (
                    <Alert variant="destructive" role="alert">
                        <AlertCircle className="size-4" aria-hidden="true" />
                        <AlertDescription>{errorMessage}</AlertDescription>
                    </Alert>
                )}

                {isCapturing && !capture ? (
                    <div className="flex items-center justify-center py-8 text-sm text-muted-foreground">
                        <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                        Loading message preview...
                    </div>
                ) : capture && !review ? (
                    <div className="space-y-4">
                        <p className="text-xs text-muted-foreground">Source: {capture.sourceLabel}</p>

                        {capture.requiresTargetConfirmation && (
                            <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3">
                                <Checkbox
                                    id="capture-confirm-target"
                                    checked={confirmedTarget}
                                    onCheckedChange={(checked) => {
                                        setConfirmedTarget(checked === true);
                                    }}
                                />
                                <Label htmlFor="capture-confirm-target" className="text-xs leading-relaxed">
                                    This message came from an unassigned chat. Confirm saving it into the selected
                                    workspace.
                                </Label>
                            </div>
                        )}

                        <div className="space-y-1.5">
                            <Label htmlFor="capture-kind" className="text-xs font-medium">
                                Kind
                            </Label>
                            <Select
                                value={kind}
                                onValueChange={(value) => {
                                    const nextKind = value as WorkspaceMemoryKind;
                                    setKind(nextKind);
                                    setBody(seedBodyFromCapture(nextKind, capture.candidateText));
                                }}
                            >
                                <SelectTrigger id="capture-kind" className="w-full">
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

                        <div className="space-y-1.5">
                            <Label htmlFor="capture-title" className="text-xs font-medium">
                                Title <span className="text-destructive">*</span>
                            </Label>
                            <Input
                                id="capture-title"
                                value={title}
                                onChange={(e) => {
                                    setTitle(e.target.value);
                                }}
                                placeholder="Short title for this memory"
                                maxLength={160}
                                required
                            />
                        </div>

                        <MemoryBodyFields kind={kind} body={body} onChange={setBody} idPrefix="capture-body" />
                    </div>
                ) : review ? (
                    <div className="space-y-2 rounded-lg border bg-muted/30 p-4 text-sm">
                        <p className="font-medium">Ready to save captured memory</p>
                        <p className="text-xs text-muted-foreground">
                            Operation: {review.operation} · Revision {review.revision} · Affected:{' '}
                            {review.affectedCount}
                        </p>
                        {review.warnings.length > 0 && (
                            <ul className="list-disc pl-4 text-xs text-muted-foreground">
                                {review.warnings.map((warning) => {
                                    return <li key={warning}>{warning}</li>;
                                })}
                            </ul>
                        )}
                    </div>
                ) : null}

                <DialogFooter className="gap-2">
                    <Button type="button" variant="ghost" onClick={handleClose} disabled={isCommitting}>
                        Cancel
                    </Button>
                    {capture && !review && (
                        <Button
                            type="button"
                            onClick={() => {
                                return void handlePrepare();
                            }}
                            disabled={isPreparing || !canReview}
                        >
                            {isPreparing && <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />}
                            Review capture
                        </Button>
                    )}
                    {review && (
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
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
