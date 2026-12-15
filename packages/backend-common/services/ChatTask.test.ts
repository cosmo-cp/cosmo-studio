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
