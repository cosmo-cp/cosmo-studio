import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

// Exercise the actual desktop reader against a bundled image in a fresh test database.
const browser = await chromium.connectOverCDP(process.env.COSMO_TEST_CDP ?? 'http://127.0.0.1:9338');
try {
    const page = browser
        .contexts()[0]
        .pages()
        .find((candidate) => {
            return candidate.url().startsWith('http://localhost:3000/');
        });
    assert.ok(page);
    const folder = new URL('../icons/', import.meta.url);
    assert.equal(
        await page.evaluate(async () => {
            return (await window.api.chat.getAllChats(null)).length;
        }),
        0,
        'Use an empty test database',
    );
    await page.evaluate(
        async ({ path, url }) => {
            const workspace = await window.api.workspace.create({ path: path });
            const chat = await window.api.chat.createChat({ title: 'App icon' });
            await window.api.chat.updateSelectedWorkspaceForChat(chat.id, workspace.id);
            await window.api.message.save({ chatId: chat.id, role: 'user', text: 'Show the app icon.' });
            await window.api.message.save({
                chatId: chat.id,
                role: 'assistant',
                text: '[App icon preview](' + url + ')',
            });
            await window.api.chat.updateSelectedChat(chat.id);
        },
        { path: fileURLToPath(folder), url: new URL('cosmo.png', folder).href },
    );
    await page.goto('http://localhost:3000/chat/');
    await page.getByText('App icon preview', { exact: true }).click({ timeout: 10000 });
    const image = page.getByRole('img', { name: 'cosmo.png' });
    await image.evaluate(
        async (element) => {
            await element.decode();
        },
        {},
        { timeout: 10000 },
    );
    if (process.env.COSMO_IMAGE_SCREENSHOT)
        await page.screenshot({
            path: process.env.COSMO_IMAGE_SCREENSHOT,
            scale: 'css',
            style: 'nextjs-portal { display:none }',
        });
    await page.getByRole('button', { name: 'Full screen', exact: true }).click();
    await page.getByRole('dialog', { name: 'Local file preview' }).getByRole('img', { name: 'cosmo.png' }).waitFor();
} finally {
    await browser.close();
}
