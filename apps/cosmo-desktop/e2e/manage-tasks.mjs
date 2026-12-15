import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { chromium } from 'playwright-core';

// Use the real chat transport with an offline OpenAI-compatible model.
let taskId;
const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const { messages, tools } = JSON.parse(body);
    const call =
        messages.at(-1).role === 'user' &&
        tools?.some((tool) => {
            return tool.function.name === 'add_task_comment';
        });
    const delta = call
        ? {
              role: 'assistant',
              tool_calls: [
                  {
                      index: 0,
                      id: 'call_1',
                      type: 'function',
                      function: {
                          name: 'add_task_comment',
                          arguments: JSON.stringify({
                              id: taskId,
                              comment: 'Include keyboard navigation in the release checklist.',
                          }),
                      },
                  },
              ],
          }
        : { role: 'assistant', content: 'Review the comment before saving.' };
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    for (const choice of [
        { delta: delta, finish_reason: null },
        { delta: {}, finish_reason: call ? 'tool_calls' : 'stop' },
    ]) {
        res.write(
            'data: ' +
                JSON.stringify({
                    id: 'chatcmpl-test',
                    model: 'fixture',
                    created: 1,
                    object: 'chat.completion.chunk',
                    choices: [{ index: 0, ...choice }],
                }) +
                '\n\n',
        );
    }
    res.end('data: [DONE]\n\n');
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const browser = await chromium.connectOverCDP(process.env.COSMO_TEST_CDP ?? 'http://127.0.0.1:9338');
try {
    const page = browser
        .contexts()[0]
        .pages()
        .find((p) => {
            return p.url().startsWith('http://localhost:3000/');
        });
    assert.ok(page);
    taskId = await page.evaluate(
        async ({ path, url }) => {
            const { workspace, chat, modelProvider, user, task } = window.api;
            if (
                (await chat.getAllChats(null)).length ||
                (await task.list({ includeClosed: true })).length ||
                (await modelProvider.getProviders()).length
            )
                throw new Error('A fresh isolated database is required');
            await user.saveExperimentalFlag('tasks', true);
            const ws = await workspace.create({ path: path, name: 'Studio' });
            await modelProvider.addProvider(
                { type: 'lmstudio', name: 'Local fixture', apiUrl: url, apiKey: 'fixture' },
                [{ modelId: 'fixture', name: 'Fixture' }],
            );
            const created = await chat.createChat({ title: 'Release planning' });
            await chat.updateSelectedWorkspaceForChat(created.id, ws.id);
            await chat.updateSelectedModelForChat(created.id, {
                selectedProvider: 'Local fixture',
                selectedModelId: 'fixture',
            });
            await chat.updateSelectedChat(created.id);
            return (
                await task.create({
                    workspaceId: ws.id,
                    title: 'Verify accessibility',
                    description: 'Check focus order in the workspace selector.',
                    provider: 'Local fixture',
                    modelId: 'fixture',
                    runtime: 'model',
                })
            ).id;
        },
        { path: process.cwd(), url: 'http://127.0.0.1:' + server.address().port + '/v1' },
    );
    await page.goto('http://localhost:3000/chat/');
    const input = page.locator('textarea:visible').last();
    for (const action of ['Cancel', 'Add comment']) {
        await input.fill('Add a comment about keyboard navigation to the accessibility task.');
        await page.getByRole('button', { name: 'Submit', exact: true }).waitFor();
        await input.press('Enter');
        const card = page.getByRole('region', { name: 'Workspace tasks' });
        await card.getByText('New comment').waitFor({ timeout: 15000 });
        await page.getByRole('button', { name: 'Submit', exact: true }).waitFor();
        assert.equal(
            (
                await page.evaluate((id) => {
                    return window.api.task.listComments(id);
                }, taskId)
            ).length,
            0,
        );
        if (action === 'Add comment' && process.env.COSMO_TEST_SCREENSHOT)
            await page.screenshot({ path: process.env.COSMO_TEST_SCREENSHOT });
        await card.getByRole('button', { name: action }).click();
    }
    await page.getByText('Task updated', { exact: true }).waitFor();
    const notes = await page.evaluate((id) => {
        return window.api.task.listComments(id);
    }, taskId);
    assert.equal(notes.length, 1);
    assert.equal(notes[0].authorType, 'human');
    assert.equal(
        (
            await page.evaluate((id) => {
                return window.api.task.get(id);
            }, taskId)
        ).status,
        'not_started',
    );
} finally {
    server.close();
    await browser.close();
}
