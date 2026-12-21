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
    assert.ok(page, 'Expected isolated Electron renderer');
    page.setDefaultTimeout(10000);
    await page.evaluate(async () => {
        const { user, workflow } = window.api;
        if ((await workflow.list(null)).length) throw new Error('Use a fresh test database');
        await user.saveExperimentalFlag('workflow', true);
        await user.saveExperimentalFlag('notifications', true);
    });
    await page.goto('http://localhost:3000/experimental/');
    await page.getByRole('button', { name: 'Notifications, 0 unread' }).waitFor();
    await page.evaluate(async () => {
        const { workflow } = window.api;
        const created = await workflow.create(
            { title: 'Offline fixture', summary: null },
            {
                nodes: [
                    { id: 'start', data: { templateId: 'start' } },
                    { id: 'end', data: { templateId: 'end' } },
                ],
                edges: [{ id: 'edge', source: 'start', target: 'end' }],
            },
        );
        await workflow.runStart({ workflowId: created.id });
    });
    await page.getByRole('button', { name: 'Notifications, 1 unread' }).click();
    const result = page.getByRole('button', { name: /Workflow completed/ });
    await result.waitFor();
    if (process.env.COSMO_TEST_SCREENSHOT) await page.screenshot({ path: process.env.COSMO_TEST_SCREENSHOT });
    await result.click();
    await page.getByText('completed', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Notifications, 0 unread' }).waitFor();
    console.log('Workflow notification smoke test passed');
} finally {
    await browser.close();
}
