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
import { Progress } from '@/components/ui/progress';
import type { WorkspaceMemoryPrepareTurnResponse } from 'core/types/workspace-memory';
import { AlertCircle, ShieldAlert } from 'lucide-react';
import { DestinationClassBadge, MEMORY_KIND_LABELS } from './memory-body-fields';

interface MemoryTurnReviewDialogProps {
    open: boolean;
    review: WorkspaceMemoryPrepareTurnResponse | null;
    errorMessage?: string | null;
    onApprove: (reviewId: string) => void;
    onStartFresh: (reviewId?: string) => void;
    onCancel: (reviewId?: string) => void;
}

/**
 * Pre-send verification dialog displaying the exact reference block, destination, and token budget before a tool-free first turn.
 */
export function MemoryTurnReviewDialog({
    open,
    review,
    errorMessage,
    onApprove,
    onStartFresh,
    onCancel,
}: MemoryTurnReviewDialogProps) {
    const tokenPercent = review
        ? Math.min(100, Math.round((review.estimatedTokens / Math.max(1, review.maxMemoryTokens)) * 100))
        : 0;

    return (
        <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) onCancel(review?.reviewId);
            }}
        >
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle>Review workspace memory context</DialogTitle>
                    <DialogDescription>
                        Confirm exactly what will be attached to this tool-free first message, or choose Start fresh to
                        send no memory.
                    </DialogDescription>
                </DialogHeader>

                {errorMessage && (
                    <Alert variant="destructive" role="alert">
                        <AlertCircle className="size-4" aria-hidden="true" />
                        <AlertDescription>{errorMessage}</AlertDescription>
                    </Alert>
                )}

                {review && (
                    <div className="space-y-4">
                        <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-medium">
                                    {review.providerDisplayName} · {review.modelIdentifier}
                                </span>
                                <DestinationClassBadge destinationClass={review.destinationClass} />
                            </div>
                            <p className="text-xs text-muted-foreground">Endpoint: {review.endpointIdentity}</p>
                            <div className="space-y-1">
                                <div className="flex justify-between text-xs text-muted-foreground">
                                    <span>Memory budget</span>
                                    <span>
                                        {review.estimatedTokens} / {review.maxMemoryTokens} tokens (
                                        {review.remainingTokens} remaining)
                                    </span>
                                </div>
                                <Progress value={tokenPercent} aria-label="Memory context token budget usage" />
                            </div>
                            <p className="text-xs text-muted-foreground">
                                Tool-free turn: tools, attachments, and ACP execution are disabled for this turn.
                            </p>
                        </div>

                        {!review.supported && (
                            <Alert variant="destructive" role="alert">
                                <AlertCircle className="size-4" aria-hidden="true" />
                                <AlertDescription>
                                    {review.unsupportedReason ||
                                        'This turn configuration does not support memory context.'}
                                </AlertDescription>
                            </Alert>
                        )}

                        {review.warnings.length > 0 && (
                            <Alert>
                                <ShieldAlert className="size-4" aria-hidden="true" />
                                <AlertDescription>
                                    <ul className="list-disc pl-4 text-xs">
                                        {review.warnings.map((warning) => {
                                            return <li key={warning}>{warning}</li>;
                                        })}
                                    </ul>
                                </AlertDescription>
                            </Alert>
                        )}

                        <div className="grid gap-3 sm:grid-cols-2">
                            <div className="space-y-1.5">
                                <p className="text-xs font-medium">Included ({review.included.length})</p>
                                <ul className="max-h-32 space-y-1 overflow-y-auto rounded-md border p-2 text-xs">
                                    {review.included.length === 0 ? (
                                        <li className="text-muted-foreground">No entries included.</li>
                                    ) : (
                                        review.included.map((item) => {
                                            return (
                                                <li key={item.id} className="flex items-center justify-between gap-2">
                                                    <span className="truncate">{item.title}</span>
                                                    <Badge variant="outline" className="shrink-0 text-[10px]">
                                                        {MEMORY_KIND_LABELS[item.kind]} v{item.version}
                                                    </Badge>
                                                </li>
                                            );
                                        })
                                    )}
                                </ul>
                            </div>

                            <div className="space-y-1.5">
                                <p className="text-xs font-medium">Omitted ({review.omitted.length})</p>
                                <ul className="max-h-32 space-y-1 overflow-y-auto rounded-md border p-2 text-xs">
                                    {review.omitted.length === 0 ? (
                                        <li className="text-muted-foreground">None omitted.</li>
                                    ) : (
                                        review.omitted.map((item, idx) => {
                                            return (
                                                <li key={`${item.id}-${idx}`} className="text-muted-foreground">
                                                    <span className="font-medium text-foreground">
                                                        {item.title || item.id}
                                                    </span>
                                                    : {item.reason}
                                                </li>
                                            );
                                        })
                                    )}
                                </ul>
                            </div>
                        </div>

                        <div className="space-y-1.5">
                            <p className="text-xs font-medium">Exact reference block ({review.blockBytes} bytes)</p>
                            <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md border bg-muted/40 p-3 font-mono text-xs">
                                {review.referenceBlock || '(empty)'}
                            </pre>
                        </div>
                    </div>
                )}

                <DialogFooter className="flex-wrap gap-2">
                    <Button
                        type="button"
                        variant="ghost"
                        onClick={() => {
                            return onCancel(review?.reviewId);
                        }}
                    >
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                            return onStartFresh(review?.reviewId);
                        }}
                    >
                        Start fresh (no memory)
                    </Button>
                    <Button
                        type="button"
                        disabled={!review || !review.supported}
                        onClick={() => {
                            if (review) onApprove(review.reviewId);
                        }}
                    >
                        Approve &amp; send
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
