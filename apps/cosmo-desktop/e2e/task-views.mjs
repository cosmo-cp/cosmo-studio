import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

// Exercise real flex sizing and keyboard selection in a fresh Electron profile.
const browser = await chromium.connectOverCDP(process.env.COSMO_TEST_CDP ?? 'http://127.0.0.1:9338');
try {
    const page = browser
        .contexts()[0]
        .pages()
        .find((p) => {
            return p.url().startsWith('http://localhost:3000/');
        });
    assert.ok(page);
    await page.evaluate(async (path) => {
        const { user, task, workspace, modelProvider } = window.api;
        if (
            (await task.list({ includeClosed: true })).length ||
            (await modelProvider.getProviders()).length ||
            (await window.api.chat.getAllChats(null)).length
        )
            throw new Error('A fresh isolated database is required');
        await user.saveExperimentalFlag('tasks', true);
        const ws = await workspace.create({ path: path, name: 'Studio' });
        await modelProvider.addProvider(
            { type: 'lmstudio', name: 'Local fixture', apiUrl: 'http://127.0.0.1:1234/v1', apiKey: 'fixture' },
            [{ modelId: 'fixture', name: 'Fixture' }],
        );
        for (let i = 1; i <= 20; i++) {
            await task.create({
                workspaceId: ws.id,
                title: 'Review milestone ' + i,
                description: 'Check keyboard navigation and focus order.\n'.repeat(60),
                provider: 'Local fixture',
                modelId: 'fixture',
                runtime: 'model',
            });
        }
    }, process.cwd());
    await page.goto('http://localhost:3000/tasks/');
    const results = page.getByTestId('task-results-scroll');
    await results.getByText('Review milestone 1', { exact: true }).waitFor();
    assert.ok(
        await results.evaluate((el) => {
            el.scrollTop = 300;
            return el.scrollTop > 0;
        }),
    );
    for (const view of ['Kanban', 'Calendar']) {
        await page.getByRole('button', { name: view, exact: true }).click();
        const tile = results.getByRole('button', { name: /Review milestone 1\b/ });
        await tile.waitFor();
        if (process.env.COSMO_TASK_SCREENSHOTS)
            await page.screenshot({ path: process.env.COSMO_TASK_SCREENSHOTS + '/' + view + '.png' });
        await tile.press('Enter');
        const detail = page.getByTestId('task-detail-scroll');
        await detail.getByText('Instructions').waitFor();
        await results.waitFor({ state: 'hidden' });
        await page.getByTitle('Change status').press('Enter');
        const menu = page.getByRole('menu');
        await menu.waitFor();
        assert.deepEqual(await menu.getByRole('menuitem').allTextContents(), [
            'Not Started',
            'In Progress',
            'Done',
            'Failed',
            'Cancelled',
            'Closed',
        ]);
        if (process.env.COSMO_TASK_SCREENSHOTS)
            await page.screenshot({ path: process.env.COSMO_TASK_SCREENSHOTS + '/' + view + '-menu.png' });
        await page.keyboard.press('Escape');
        await menu.waitFor({ state: 'hidden' });
        assert.ok(
            await detail.evaluate((el) => {
                el.scrollTop = 300;
                return el.scrollTop > 0;
            }),
        );
        if (process.env.COSMO_TASK_SCREENSHOTS)
            await page.screenshot({ path: process.env.COSMO_TASK_SCREENSHOTS + '/' + view + '-detail.png' });
        await page.getByRole('button', { name: 'Close view' }).press('Enter');
        await detail.waitFor({ state: 'hidden' });
        await tile.waitFor();
    }
} finally {
    await browser.close();
}
