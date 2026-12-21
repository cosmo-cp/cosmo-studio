import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.connectOverCDP(process.env.COSMO_TEST_CDP ?? 'http://127.0.0.1:9338');
try {
    const page = browser
        .contexts()
        .flatMap((context) => {
            return context.pages();
        })
        .find((candidate) => {
            return candidate.url().startsWith('http://localhost:3000/');
        });
    assert.ok(page, 'Start the Electron development renderer with an isolated database');
    await page.evaluate(async () => {
        const { chat, user, modelProvider, task } = window.api;
        if (
            (await chat.getAllChats(null)).length ||
            (await task.list()).length ||
            (await modelProvider.getProviders()).length
        )
            throw new Error('Use a fresh test database');
        await user.saveExperimentalFlag('tasks', true);
        await modelProvider.addProvider({ type: 'openai', name: 'Offline fixture', apiKey: 'fixture' }, [
            { modelId: 'example', name: 'Example model' },
        ]);
        const created = await chat.createChat({ title: 'Release planning' });
        await chat.updateSelectedChat(created.id);
    });
    await page.goto('http://localhost:3000/chat/');
    const input = page.locator('textarea:visible').last();
    await input.fill('/task Discard this proposal');
    await input.press('Enter');
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(
        (
            await page.evaluate(() => {
                return window.api.task.list();
            })
        ).length,
        0,
    );
    await input.fill('/task Verify keyboard navigation');
    await input.press('Enter');
    await page
        .getByTestId('task-description-input')
        .fill('Check keyboard focus in the workspace selector and add a regression test.');
    await page.getByText('Enter a folder path').click();
    await page.getByTestId('task-workspace-input').fill(process.cwd());
    if (process.env.COSMO_TEST_SCREENSHOT) await page.screenshot({ path: process.env.COSMO_TEST_SCREENSHOT });
    await page.getByTestId('submit-create-task').click();
    await page.getByRole('link', { name: 'View task' }).click();
    await page.getByText('Verify keyboard navigation', { exact: true }).first().waitFor();
    const tasks = await page.evaluate(() => {
        return window.api.task.list();
    });
    assert.equal(tasks.length, 1);
    assert.equal(tasks[0].status, 'not_started');
} finally {
    await browser.close();
}
