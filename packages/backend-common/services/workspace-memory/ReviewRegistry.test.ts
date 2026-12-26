import { describe, expect, it } from 'vitest';
import { ReviewRegistry } from './ReviewRegistry';

describe('ReviewRegistry', () => {
    it('issues opaque single-use handles bound to caller, purpose, and expiry', () => {
        let now = 1_000_000;
        const registry = new ReviewRegistry({
            clock: {
                now: () => {
                    return now;
                },
            },
            defaultTtlMs: 5_000,
        });

        const rec = registry.issue({
            purpose: 'turn',
            callerId: 'win-1',
            workspaceId: 'ws-1',
            payload: { digest: 'abc' },
        });
        expect(rec.handle.length).toBeGreaterThanOrEqual(24);
        expect(registry.get(rec.handle, 'turn', 'win-1')).toBeDefined();
        expect(registry.get(rec.handle, 'turn', 'win-2')).toBeUndefined();
        expect(registry.get(rec.handle, 'write', 'win-1')).toBeUndefined();

        const reserved = registry.reserve(rec.handle, 'turn', 'win-1');
        expect(reserved.status).toBe('reserved');
        expect(() => {
            return registry.reserve(rec.handle, 'turn', 'win-1');
        }).toThrow();

        registry.release(rec.handle, 'turn', 'win-1');
        expect(registry.get(rec.handle, 'turn', 'win-1')?.status).toBe('ready');

        registry.reserve(rec.handle, 'turn', 'win-1');
        registry.consume(rec.handle, 'turn', 'win-1');
        expect(registry.get(rec.handle, 'turn', 'win-1')).toBeUndefined();
        expect(() => {
            return registry.consume(rec.handle, 'turn', 'win-1');
        }).toThrow();

        const expiring = registry.issue({
            purpose: 'capture',
            callerId: 'win-1',
            workspaceId: 'ws-1',
            payload: {},
        });
        now += 5_001;
        expect(registry.get(expiring.handle, 'capture', 'win-1')).toBeUndefined();
    });

    it('enforces max outstanding handles and rejects when all slots are reserved', () => {
        const registry = new ReviewRegistry({ maxEntries: 2 });
        const r1 = registry.issue({ purpose: 'write', callerId: 'c1', workspaceId: 'w1', payload: 1 });
        const r2 = registry.issue({ purpose: 'write', callerId: 'c1', workspaceId: 'w1', payload: 2 });
        const r3 = registry.issue({ purpose: 'write', callerId: 'c1', workspaceId: 'w1', payload: 3 });

        expect(registry.get(r1.handle, 'write', 'c1')).toBeUndefined();
        expect(registry.get(r2.handle, 'write', 'c1')).toBeDefined();
        expect(registry.get(r3.handle, 'write', 'c1')).toBeDefined();

        registry.reserve(r2.handle, 'write', 'c1');
        registry.reserve(r3.handle, 'write', 'c1');
        expect(() => {
            return registry.issue({ purpose: 'write', callerId: 'c1', workspaceId: 'w1', payload: 4 });
        }).toThrow();
    });

    it('cancels only caller-owned handles and invalidates by workspace and purpose', () => {
        const registry = new ReviewRegistry();
        const turnHandle = registry.issue({ purpose: 'turn', callerId: 'win-1', workspaceId: 'ws-a', payload: {} });
        const exportHandle = registry.issue({ purpose: 'export', callerId: 'win-1', workspaceId: 'ws-a', payload: {} });
        const otherWs = registry.issue({ purpose: 'turn', callerId: 'win-1', workspaceId: 'ws-b', payload: {} });

        expect(registry.cancel(turnHandle.handle, 'win-2')).toBe('alreadySettled');
        expect(registry.get(turnHandle.handle, 'turn', 'win-1')).toBeDefined();

        const removed = registry.invalidateByWorkspace('ws-a', ['turn']);
        expect(removed).toBe(1);
        expect(registry.get(turnHandle.handle, 'turn', 'win-1')).toBeUndefined();
        expect(registry.get(exportHandle.handle, 'export', 'win-1')).toBeDefined();
        expect(registry.get(otherWs.handle, 'turn', 'win-1')).toBeDefined();
    });
});
