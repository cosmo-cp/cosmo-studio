import { expect, it, vi } from 'vitest';
import { parse, stringify } from 'superjson';
import { taskHttpApi } from './http-api/task';

// Exercise the generated RPC wire format without a running HTTP server.
it('forwards only the review UUID to the task controller', async () => {
    const id = crypto.randomUUID();
    const fetch = vi.fn().mockResolvedValue(new Response(stringify({ ok: true, result: { id: 'saved' } })));
    vi.stubGlobal('fetch', fetch);
    try {
        expect(await taskHttpApi.confirmReview(id)).toEqual({ id: 'saved' });
        expect(fetch.mock.calls[0][0]).toContain('/rpc/task/confirmReview');
        expect(parse(fetch.mock.calls[0][1].body)).toEqual({ args: [id] });
    } finally {
        vi.unstubAllGlobals();
    }
});

it('sends the ordered plan as a single RPC argument', async () => {
    const steps = ['Audit', 'Verify'].map((title) => {
        return { title: title, description: title, workspacePath: '/studio', requestId: crypto.randomUUID() };
    });
    const fetch = vi.fn().mockResolvedValue(new Response(stringify({ ok: true, result: [] })));
    vi.stubGlobal('fetch', fetch);
    try {
        await taskHttpApi.createPlan(steps);
        expect(fetch.mock.calls[0][0]).toContain('/rpc/task/createPlan');
        expect(parse(fetch.mock.calls[0][1].body)).toEqual({ args: [steps] });
    } finally {
        vi.unstubAllGlobals();
    }
});
