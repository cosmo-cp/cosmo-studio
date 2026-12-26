'use client';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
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
import { Progress } from '@/components/ui/progress';
import type {
    WorkspaceMemoryBody,
    WorkspaceMemoryGenerateDraftResponse,
    WorkspaceMemoryPrepareDraftResponse,
} from 'core/types/workspace-memory';
import { AlertCircle, Loader2, ShieldAlert, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
    formatWorkspaceMemoryFailure,
    useCancelMemoryHandleMutation,
    useCommitMemoryWriteMutation,
    useGenerateMemoryDraftMutation,
    usePrepareMemoryDraftMutation,
    usePrepareMemoryWriteMutation,
} from '../workspace-memory-api';
import { DestinationClassBadge, MemoryBodyFields } from './memory-body-fields';

interface MemoryDraftDialogProps {
    open: boolean;
    workspaceId: string;
    kind: 'brief' | 'handover';
    modelIdentifier: string;
    personaId?: string;
    sources: Array<{ chatId: string; messageId: string; range?: { start: number; end: number } }>;
    onOpenChange: (open: boolean) => void;
    onSaved?: (entryId?: string) => void;
    onFallbackManual?: (kind: 'brief' | 'handover') => void;
}

/**
 * AI-assisted brief and handover dialog: previews excerpts and destination before one tool-free generation, then requires review before saving.
 */
export function MemoryDraftDialog({
    open,
    workspaceId,
    kind,
    modelIdentifier,
    personaId,
    sources,
    onOpenChange,
    onSaved,
    onFallbackManual,
}: MemoryDraftDialogProps) {
    const [prepareDraft, { isLoading: isPreparingDraft }] = usePrepareMemoryDraftMutation();
    const [generateDraft, { isLoading: isGenerating }] = useGenerateMemoryDraftMutation();
    const [prepareWrite, { isLoading: isPreparingWrite }] = usePrepareMemoryWriteMutation();
    const [commitWrite, { isLoading: isCommitting }] = useCommitMemoryWriteMutation();
    const [cancelHandle] = useCancelMemoryHandleMutation();

    const generationRef = useRef(0);
    const [preview, setPreview] = useState<WorkspaceMemoryPrepareDraftResponse | null>(null);
    const [draft, setDraft] = useState<WorkspaceMemoryGenerateDraftResponse | null>(null);
    const [operationId, setOperationId] = useState<string | null>(null);
    const [title, setTitle] = useState('');
    const [body, setBody] = useState<WorkspaceMemoryBody>({});
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const prepareDraftRef = useRef(prepareDraft);
    prepareDraftRef.current = prepareDraft;
    const sourcesKey = JSON.stringify(sources);

    useEffect(() => {
        if (!open) {
            generationRef.current += 1;
            return;
        }
        const token = ++generationRef.current;
        setPreview(null);
        setDraft(null);
        setOperationId(null);
        setErrorMessage(null);

        void prepareDraftRef
            .current({
                workspaceId: workspaceId,
                kind: kind,
                sources: JSON.parse(sourcesKey) as MemoryDraftDialogProps['sources'],
                modelIdentifier: modelIdentifier,
                ...(personaId ? { personaId: personaId } : {}),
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
                setPreview(result.data.data);
            });
    }, [open, workspaceId, kind, modelIdentifier, personaId, sourcesKey]);

    const handleDismiss = () => {
        generationRef.current += 1;
        if (operationId) void cancelHandle({ handle: operationId });
        if (preview) void cancelHandle({ handle: preview.reviewId });
        if (draft) void cancelHandle({ handle: draft.draftId });
        onOpenChange(false);
    };

    const handleGenerate = async () => {
        if (!preview) return;
        const token = ++generationRef.current;
        const opId = crypto.randomUUID();
        setOperationId(opId);
        setErrorMessage(null);

        const result = await generateDraft({
            reviewId: preview.reviewId,
            operationId: opId,
        });
        if (token !== generationRef.current) return;
        setOperationId(null);

        if ('error' in result) {
            setErrorMessage(result.error);
            return;
        }
        if (!result.data.ok) {
            setErrorMessage(formatWorkspaceMemoryFailure(result.data));
            return;
        }
        setDraft(result.data.data);
        setTitle(result.data.data.title);
        setBody(result.data.data.body);
    };

    const handleSave = async () => {
        if (!draft) return;
        setErrorMessage(null);
        if (!title.trim()) {
            setErrorMessage('Title is required.');
            return;
        }
        const requestId = crypto.randomUUID();
        const entryId = crypto.randomUUID();
        const change = {
            action: 'create' as const,
            entryId: entryId,
            kind: kind,
            title: title.trim(),
            body: body,
            draftId: draft.draftId,
        };
        const prepared = await prepareWrite({
            workspaceId: workspaceId,
            requestId: requestId,
            change: change,
        });
        if ('error' in prepared) {
            setErrorMessage(prepared.error);
            return;
        }
        if (!prepared.data.ok) {
            setErrorMessage(formatWorkspaceMemoryFailure(prepared.data));
            return;
        }
        const committed = await commitWrite({
            workspaceId: workspaceId,
            requestId: requestId,
            ticket: prepared.data.data.ticket,
            change: change,
        });
        if ('error' in committed) {
            setErrorMessage(committed.error);
            return;
        }
        if (!committed.data.ok) {
            setErrorMessage(formatWorkspaceMemoryFailure(committed.data));
            return;
        }
        onOpenChange(false);
        onSaved?.(committed.data.data.entryId);
    };

    const tokenPercent = preview
        ? Math.min(100, Math.round((preview.estimatedInputTokens / Math.max(1, preview.maxInputTokens)) * 100))
        : 0;

    return (
        <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) handleDismiss();
            }}
        >
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Sparkles className="size-4" aria-hidden="true" />
                        <span>Draft {kind === 'brief' ? 'project brief' : 'handover'}</span>
                    </DialogTitle>
                    <DialogDescription>
                        Single tool-free generation from reviewed excerpts. Nothing is saved until you confirm Save.
                    </DialogDescription>
                </DialogHeader>

                {errorMessage && (
                    <Alert variant="destructive" role="alert">
                        <AlertCircle className="size-4" aria-hidden="true" />
                        <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                            <span>{errorMessage}</span>
                            {onFallbackManual && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => {
                                        handleDismiss();
                                        onFallbackManual(kind);
                                    }}
                                >
                                    Write manually
                                </Button>
                            )}
                        </AlertDescription>
                    </Alert>
                )}

                {isPreparingDraft && !preview ? (
                    <div className="flex items-center justify-center py-8 text-sm text-muted-foreground">
                        <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                        Preparing sanitized excerpts...
                    </div>
                ) : preview && !draft ? (
                    <div className="space-y-4">
                        <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-medium">
                                    {preview.providerDisplayName} · {preview.modelIdentifier}
                                </span>
                                <DestinationClassBadge destinationClass={preview.destinationClass} />
                            </div>
                            <p className="text-xs text-muted-foreground">Endpoint: {preview.endpointIdentity}</p>
                            <div className="space-y-1">
                                <div className="flex justify-between text-xs text-muted-foreground">
                                    <span>Estimated input</span>
                                    <span>
                                        {preview.estimatedInputTokens} / {preview.maxInputTokens} tokens
                                    </span>
                                </div>
                                <Progress value={tokenPercent} aria-label="Estimated input token usage" />
                            </div>
                            <p className="text-xs text-muted-foreground">
                                Tool-free mode: no tools, attachments, ACP execution, or task runs are permitted.
                            </p>
                        </div>

                        {preview.warnings.length > 0 && (
                            <Alert>
                                <ShieldAlert className="size-4" aria-hidden="true" />
                                <AlertDescription>
                                    <ul className="list-disc pl-4 text-xs">
                                        {preview.warnings.map((warning) => {
                                            return <li key={warning}>{warning}</li>;
                                        })}
                                    </ul>
                                </AlertDescription>
                            </Alert>
                        )}

                        <div className="space-y-2">
                            <p className="text-xs font-medium">Selected excerpts ({preview.sourceExcerpts.length})</p>
                            <div className="max-h-48 space-y-2 overflow-y-auto rounded-md border p-2">
                                {preview.sourceExcerpts.map((excerpt) => {
                                    return (
                                        <div
                                            key={`${excerpt.chatId}-${excerpt.messageId}`}
                                            className="rounded bg-muted/40 p-2 text-xs"
                                        >
                                            <Badge variant="outline" className="mb-1 text-[10px]">
                                                {excerpt.role}
                                            </Badge>
                                            <p className="whitespace-pre-wrap break-words">{excerpt.text}</p>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        {preview.omissions.length > 0 && (
                            <div className="space-y-1">
                                <p className="text-xs font-medium text-muted-foreground">
                                    Omitted ({preview.omissions.length})
                                </p>
                                <ul className="list-disc pl-4 text-xs text-muted-foreground">
                                    {preview.omissions.map((item, idx) => {
                                        return <li key={`${item.messageId ?? idx}-${item.reason}`}>{item.reason}</li>;
                                    })}
                                </ul>
                            </div>
                        )}
                    </div>
                ) : draft ? (
                    <div className="space-y-4">
                        {!draft.structured && (
                            <Alert>
                                <AlertCircle className="size-4" aria-hidden="true" />
                                <AlertDescription className="text-xs">
                                    Model output was unstructured. Review and edit the fields below before saving.
                                </AlertDescription>
                            </Alert>
                        )}
                        {(draft.unresolvedItems.length > 0 || draft.warnings.length > 0) && (
                            <Alert>
                                <ShieldAlert className="size-4" aria-hidden="true" />
                                <AlertDescription className="space-y-1 text-xs">
                                    {draft.warnings.map((warning) => {
                                        return <p key={warning}>{warning}</p>;
                                    })}
                                    {draft.unresolvedItems.length > 0 && (
                                        <ul className="list-disc pl-4">
                                            {draft.unresolvedItems.map((item) => {
                                                return <li key={item}>Unverified: {item}</li>;
                                            })}
                                        </ul>
                                    )}
                                </AlertDescription>
                            </Alert>
                        )}
                        <div className="space-y-1.5">
                            <Label htmlFor="draft-title" className="text-xs font-medium">
                                Title <span className="text-destructive">*</span>
                            </Label>
                            <Input
                                id="draft-title"
                                value={title}
                                onChange={(e) => {
                                    setTitle(e.target.value);
                                }}
                                maxLength={160}
                            />
                        </div>
                        <MemoryBodyFields kind={kind} body={body} onChange={setBody} idPrefix="draft-body" />
                    </div>
                ) : null}

                <DialogFooter className="gap-2">
                    <Button type="button" variant="ghost" onClick={handleDismiss}>
                        {isGenerating ? 'Cancel generation' : 'Dismiss'}
                    </Button>
                    {preview && !draft && (
                        <Button
                            type="button"
                            onClick={() => {
                                return void handleGenerate();
                            }}
                            disabled={isGenerating}
                        >
                            {isGenerating && <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />}
                            Generate draft
                        </Button>
                    )}
                    {draft && (
                        <Button
                            type="button"
                            onClick={() => {
                                return void handleSave();
                            }}
                            disabled={isPreparingWrite || isCommitting}
                        >
                            {(isPreparingWrite || isCommitting) && (
                                <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                            )}
                            Save {kind}
                        </Button>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
