import { describe, expect, it } from 'vitest';
import type { Request, Response } from 'express';
import { HttpWorkspaceMemoryExportSink } from './services/HttpWorkspaceMemoryExportSink';
import { isAllowedMemoryHttpRequest, resolveHttpCallerId } from './services/memoryHttpSecurity';

describe('HTTP Workspace Memory export sink & origin security', () => {
    it('binds single-use tokens to caller session and removes them on redemption', async () => {
        const sink = new HttpWorkspaceMemoryExportSink();
        const delivered = await sink.deliver({
            exportId: 'exp-1',
            proposedFilename: 'workspace-memory-alpha.md',
            callerId: 'http-session-1',
            signal: new AbortController().signal,
            writeChunks: async (write) => {
                await write('# Export\n');
                return 9;
            },
        });

        expect(delivered.mode).toBe('http');
        if (delivered.mode !== 'http') return;

        // Wrong session cannot redeem.
        expect(sink.redeem(delivered.downloadToken, 'http-session-2')).toBeUndefined();
        // Owning session redeems once.
        const first = sink.redeem(delivered.downloadToken, 'http-session-1');
        expect(first?.content).toBe('# Export\n');
        // Replay fails.
        expect(sink.redeem(delivered.downloadToken, 'http-session-1')).toBeUndefined();
    });

    it('rejects cross-origin production requests and accepts same-origin loopback', () => {
        const prevEnv = process.env.NODE_ENV;
        process.env.NODE_ENV = 'production';
        try {
            const sameOrigin = {
                headers: { host: '127.0.0.1:4000', origin: 'http://127.0.0.1:4000' },
            } as unknown as Request;
            const crossOrigin = {
                headers: { host: '127.0.0.1:4000', origin: 'https://evil.example' },
            } as unknown as Request;
            const noOriginLoopback = {
                headers: { host: '127.0.0.1:4000' },
            } as unknown as Request;
            const badHost = {
                headers: { host: 'evil.example' },
            } as unknown as Request;

            expect(isAllowedMemoryHttpRequest(sameOrigin)).toBe(true);
            expect(isAllowedMemoryHttpRequest(crossOrigin)).toBe(false);
            expect(isAllowedMemoryHttpRequest(noOriginLoopback)).toBe(true);
            expect(isAllowedMemoryHttpRequest(badHost)).toBe(false);
            expect(resolveHttpCallerId({ headers: { 'x-cosmo-session': 'sess-123' } } as unknown as Request)).toBe(
                'http-session-sess-123',
            );
            void ({} as Response);
        } finally {
            process.env.NODE_ENV = prevEnv;
        }
    });
});
