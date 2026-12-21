/** Holds transient task text for local readers. Execution and persistence belong to TaskExecutionService. */
import { randomUUID } from 'node:crypto';

export class TaskOutput {
    private readonly readers = new Map<string, { taskId: string; run: string; text: string; timer: NodeJS.Timeout }>();

    /** Give the controller a fresh handle for an active execution, rejecting excessive subscriptions. */
    open(taskId: string, run: string): string {
        if (this.readers.size >= 64) throw new Error('Too many live views');
        const id = randomUUID();
        const timer = setTimeout(
            /** Release abandoned views when a renderer disconnects. */
            () => {
                this.readers.delete(id);
            },
            30000,
        ).unref();
        this.readers.set(id, { taskId: taskId, run: run, text: '', timer: timer });
        return id;
    }

    /** Deliver generated text only to readers present for this run, bounding stalled queues. */
    publish(run: string, text: string) {
        for (const reader of this.readers.values()) {
            if (reader.run === run) {
                reader.text += text;
                if (reader.text.length > 65536) reader.text = '[Earlier output omitted]\n' + reader.text.slice(-64000);
            }
        }
    }

    /** Drain one local reader. Return null on close, expiry or after the final batch. */
    read(taskId: string, id: string, run: string | undefined, close: boolean): string | null {
        const reader = this.readers.get(id);
        if (!reader || reader.taskId !== taskId) return null;
        if (close || reader.run !== run) {
            clearTimeout(reader.timer);
            this.readers.delete(id);
            return close ? null : reader.text || null;
        }
        reader.timer.refresh();
        const text = reader.text;
        reader.text = '';
        return text;
    }
}
