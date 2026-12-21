import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

// Use the packaged renderer with a fresh test profile and no main-process debugging.
const browser = await chromium.connectOverCDP(process.env.COSMO_TEST_CDP ?? 'http://127.0.0.1:9338');
try {
    const page = browser
        .contexts()[0]
        .pages()
        .find((candidate) => {
            return candidate.url().startsWith('app://bundle/');
        });
    assert.ok(page);
    await page.evaluate(async () => {
        if ((await window.api.workflow.list(null)).length) throw new Error('Use a fresh test database');
        await window.api.user.saveExperimentalFlag('notifications', true);
    });
    await page.goto('app://bundle/personalization/notifications/');
    const button = page.getByRole('button', { name: 'Open notification settings' });
    await button.waitFor();
    await page.setViewportSize({ width: 390, height: 740 });
    assert.ok(
        await button.evaluate((element) => {
            const bounds = element.getBoundingClientRect();
            return (
                bounds.left >= 0 &&
                bounds.right <= innerWidth &&
                element.closest('section').scrollWidth <= element.closest('section').clientWidth
            );
        }),
    );
    await button.focus();
    if (process.env.COSMO_TEST_SCREENSHOT) await page.screenshot({ path: process.env.COSMO_TEST_SCREENSHOT });
    if (process.env.COSMO_TEST_OPEN_SETTINGS === '1') {
        assert.equal(
            await page.evaluate(() => {
                return window.api.openNotificationSettings();
            }),
            true,
        );
    }
} finally {
    await browser.close();
}
