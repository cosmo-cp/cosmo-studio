/** Offers an opt-in task viewer. The local runtime owns execution and queues, the dialog owns display text. */
import { Button } from '@/components/ui/button';
import { Dialog, DialogTrigger, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useAppDataSource } from '@/lib/store/hooks';
import { useEffect, useRef, useState } from 'react';

/** Mount only while the dialog is open so transient batches never enter the query cache. */
function Output({ taskId }: { taskId: string }) {
    const { task } = useAppDataSource();
    const [text, setText] = useState('');
    const [status, setStatus] = useState('Waiting for new output…');
    const area = useRef<HTMLPreElement>(null);
    const follow = useRef(true);
    useEffect(
        /** Follow the latest batch unless the reader has scrolled back. */
        () => {
            if (text && follow.current && area.current) area.current.scrollTop = area.current.scrollHeight;
        },
        [text],
    );
    useEffect(
        /** Serialize drains for this mount and ignore responses arriving after dismissal. */
        () => {
            let stopped = false;
            let reader: string | null = null;
            let timer: ReturnType<typeof setTimeout> | undefined;
            /** Release the handle once, relying on expiry if the connection fails. */
            function release() {
                if (!reader) return;
                void task.readOutput(taskId, reader, true).catch(
                    /** A disconnected reader expires automatically. */
                    () => {
                        return undefined;
                    },
                );
                reader = null;
            }
            /** Start empty, then consume only this reader's pending text until the run ends. */
            async function poll() {
                try {
                    if (!reader) reader = await task.openOutput(taskId);
                    if (stopped) {
                        release();
                        return;
                    }
                    const batch = reader ? await task.readOutput(taskId, reader, false) : null;
                    if (stopped) return;
                    if (batch === null) {
                        reader = null;
                        setStatus('Live output ended.');
                        return;
                    }
                    if (batch) {
                        setStatus('Receiving live output');
                        setText(
                            /** Bound the dialog history for long runs. */
                            (previous) => {
                                const next = previous + batch;
                                return next.length > 262144 ? '[Earlier output omitted]\n' + next.slice(-260000) : next;
                            },
                        );
                    }
                    timer = setTimeout(poll, 350);
                } catch {
                    release();
                    if (!stopped) setStatus('Connection lost. Close and reopen to try again.');
                }
            }
            void poll();
            return () => {
                stopped = true;
                clearTimeout(timer);
                release();
            };
        },
        [task, taskId],
    );
    return (
        <>
            <p role="status" className="text-sm text-muted-foreground">
                {status}
            </p>
            {text && (
                <pre
                    ref={area}
                    tabIndex={0}
                    onScroll={
                        /** Pause following when reviewing earlier lines. */
                        ({ currentTarget: el }) => {
                            follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
                        }
                    }
                    className="max-h-[50dvh] overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3 text-sm"
                >
                    {text}
                </pre>
            )}
        </>
    );
}

/** Let task details retain a final batch until dismissal even when the task finishes. */
export function TaskLiveOutput({ taskId, running }: { taskId: string; running: boolean }) {
    const [open, setOpen] = useState(false);
    return (
        <Dialog open={open} onOpenChange={setOpen}>
            {running && (
                <DialogTrigger asChild>
                    <Button size="sm" variant="outline">
                        Show live output
                    </Button>
                </DialogTrigger>
            )}
            <DialogContent className="min-w-0 sm:max-w-2xl [&>*]:min-w-0">
                <DialogTitle>Live task output</DialogTitle>
                <DialogDescription>
                    Only new text appears here. Closing clears this view and leaves the task running.
                </DialogDescription>
                {open && <Output taskId={taskId} />}
            </DialogContent>
        </Dialog>
    );
}
