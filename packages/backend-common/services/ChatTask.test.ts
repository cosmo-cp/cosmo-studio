import { it, expect } from 'vitest';
import { taskClient, taskProposal } from './ChatTask';

it('restricts agent proposals to reviewed text', async () => {
    const proposal = taskProposal(crypto.randomUUID());
    const client = taskClient(proposal.execute);
    expect((await client.listTools()).tools[0].name).toBe('create_task');
    await expect(client.callTool({ name: 'run_task' })).rejects.toThrow();
    const input = { title: 'Review', description: 'Review the change' };
    await expect(
        client.callTool({ name: 'create_task', arguments: { ...input, workspacePath: '/other' } }),
    ).rejects.toThrow();
    expect(proposal.draft).toBeUndefined();
    await client.callTool({ name: 'create_task', arguments: input });
    expect(proposal.draft).toMatchObject(input);
});

it('drafts ordered steps with stable, distinct IDs and rejects injected assignments', async () => {
    const turn = crypto.randomUUID();
    const first = { title: 'Plan', description: 'Propose checks' };
    const next = { title: 'Verify', description: 'Run checks', acceptanceCriteria: ['Pass'] };
    const proposal = taskProposal(turn);
    expect(() => {
        proposal.execute({ ...first, followUps: [{ ...next, agentId: 'fake' }] });
    }).toThrow();
    expect(() => {
        proposal.execute({ ...first, followUps: Array(10).fill(next) });
    }).toThrow();
    const input = { ...first, followUps: [next, next] };
    await taskClient(proposal.execute).callTool({ name: 'create_task', arguments: input });
    const retry = taskProposal(turn);
    retry.execute(input);
    expect(proposal.draft).toEqual(retry.draft);
    const children = proposal.draft?.followUps ?? [];
    expect(
        new Set([
            turn,
            ...children.map((child) => {
                return child.requestId;
            }),
        ]).size,
    ).toBe(3);
    expect(children[0].description).toContain('- Pass');
});
