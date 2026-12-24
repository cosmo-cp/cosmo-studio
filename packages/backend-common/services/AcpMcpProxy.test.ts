import { createMCPClient } from '@ai-sdk/mcp';
import { describe, expect, it, vi } from 'vitest';
import { startAcpMcpProxy } from './AcpMcpProxy';
import { TASK_COMPLETION_SERVER_ID, TASK_COMPLETION_TOOL_NAME } from './TaskCompletion';

describe('ACP MCP filtering proxy', () => {
    it('routes built-in proposals without an upstream server', async () => {
        const draft = vi.fn().mockReturnValue('Review draft');
        const proxy = await startAcpMcpProxy({} as never, [], undefined, draft);
        const client = await createMCPClient({ transport: { type: 'http', url: proxy.urlForServer('cosmo-task') } });
        try {
            expect((await client.listTools()).tools[0].name).toBe('create_task');
            const input = { title: 'Review', description: 'Check tests' };
            await client.callTool({ name: 'create_task', arguments: input });
            expect(draft).toHaveBeenCalledWith(input);
            await client.callTool({ name: 'list_tasks', arguments: { status: 'done' } });
            expect(draft).toHaveBeenCalledWith({ status: 'done' }, 'list_tasks');
        } finally {
            await client.close();
            proxy.close();
        }
    });
    it('routes and validates built-in task completion verdicts without an upstream server', async () => {
        const completeTask = vi.fn().mockReturnValue('Task status recorded as done.');
        const proxy = await startAcpMcpProxy({} as never, [], undefined, undefined, completeTask);
        const client = await createMCPClient({
            transport: { type: 'http', url: proxy.urlForServer(TASK_COMPLETION_SERVER_ID) },
        });
        try {
            expect(
                (await client.listTools()).tools.map((tool) => {
                    return tool.name;
                }),
            ).toEqual([TASK_COMPLETION_TOOL_NAME]);
            await client.callTool({
                name: TASK_COMPLETION_TOOL_NAME,
                arguments: { status: 'done', summary: 'Implemented and verified.' },
            });
            expect(completeTask).toHaveBeenCalledWith({ status: 'done', summary: 'Implemented and verified.' });
            await expect(
                client.callTool({
                    name: TASK_COMPLETION_TOOL_NAME,
                    arguments: { status: 'done', summary: '   ' },
                }),
            ).rejects.toThrow();
            await expect(
                client.callTool({
                    name: TASK_COMPLETION_TOOL_NAME,
                    arguments: { status: 'done', summary: 'ok', extra: true },
                }),
            ).rejects.toThrow();
            await expect(client.callTool({ name: 'other_tool', arguments: {} })).rejects.toThrow();
            expect(completeTask).toHaveBeenCalledTimes(1);
        } finally {
            await client.close();
            proxy.close();
        }
    });
    it('lists and executes only selected tools and isolates servers', async () => {
        const upstream = {
            listTools: vi.fn().mockResolvedValue({
                tools: [
                    { name: 'allowed', inputSchema: { type: 'object', properties: {} } },
                    { name: 'blocked', inputSchema: { type: 'object', properties: {} } },
                ],
            }),
            callTool: vi.fn().mockResolvedValue({ content: [{ type: 'text', text: 'ok' }] }),
        };
        const manager = { getClient: vi.fn().mockReturnValue(upstream) };
        const proxy = await startAcpMcpProxy(manager as never, [{ serverId: 's1', name: 'allowed' }]);
        const client = await createMCPClient({ transport: { type: 'http', url: proxy.urlForServer('s1') } });
        try {
            const tools = await client.listTools();
            expect(
                tools.tools.map((tool) => {
                    return tool.name;
                }),
            ).toEqual(['allowed']);
            await client.callTool({ name: 'allowed', arguments: { x: 1 } });
            expect(upstream.callTool).toHaveBeenCalledWith({ name: 'allowed', arguments: { x: 1 } });
            await expect(client.callTool({ name: 'blocked' })).rejects.toThrow();
            expect(upstream.callTool).toHaveBeenCalledTimes(1);
            expect((await fetch(proxy.urlForServer('s2'), { method: 'POST' })).status).toBe(404);
        } finally {
            await client.close();
            proxy.close();
        }
    });
});
