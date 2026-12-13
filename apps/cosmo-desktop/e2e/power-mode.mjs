import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const endpoint = process.env.COSMO_TEST_CDP ?? 'http://127.0.0.1:9338';
const browser = await chromium.connectOverCDP(endpoint);
try {
    const page = browser
        .contexts()
        .flatMap((context) => {
            return context.pages();
        })
        .find((candidate) => {
            return candidate.url().startsWith('http://localhost:3000/');
        });
    assert.ok(page, 'Expected the Cosmo Electron development renderer');
    await page.waitForFunction(async () => {
        const result = await window.api?.powerMode.layout({ action: 'get' });
        return result?.status === 'loaded';
    });
    const profile = await page.evaluate(async () => {
        const result = await window.api.powerMode.layout({ action: 'get' });
        return result.profile;
    });
    assert.match(profile, /^cosmo-power-mode-smoke/, 'Use an isolated Power Mode smoke-test database');
    const chats = await page.evaluate(async () => {
        const examples = [
            {
                title: 'SaaS Architecture',
                prompt: 'What should I consider when designing a multi-tenant SaaS platform?',
                response:
                    '**Recommended architecture**\n\nSeparate the application services, identity provider, and data layer.\n\n1. Identify the tenant at the gateway.\n2. Enforce tenant scope at every data access point.\n3. Measure usage and latency per tenant.',
            },
            {
                title: 'Authentication Design',
                prompt: 'How can we use OpenID Connect for tenant-aware authentication?',
                response:
                    '**Authentication flow**\n\nUse Authorization Code with PKCE for interactive sign-in. Validate the issuer and audience before reading tenant claims.\n\nKeep tenant membership and authorization checks in the application service.',
            },
        ];
        const existing = await window.api.chat.getAllChats(null);
        for (const chat of existing) {
            if (
                examples.some(({ title, prompt }) => {
                    return title === chat.title || prompt.slice(0, 50) === chat.title;
                })
            )
                await window.api.chat.deleteChat(chat.id);
        }
        return Promise.all(
            examples.map(async ({ title, prompt, response }) => {
                const chat = await window.api.chat.createChat({ title: title });
                await window.api.message.save({ chatId: chat.id, role: 'user', text: prompt });
                await window.api.message.save({ chatId: chat.id, role: 'assistant', text: response });
                await window.api.chat.updateChat(chat.id, { title: title });
                return chat.id;
            }),
        );
    });
    const seeded = await page.evaluate(async ([id]) => {
        await window.api.chat.updateSelectedChat(id);
        const current = await window.api.powerMode.layout({ action: 'get' });
        const panel = crypto.randomUUID();
        for (const key of Object.keys(localStorage)) {
            if (key === `cosmo:desktop:power-mode:v1:${current.profile}`) localStorage.removeItem(key);
        }
        return window.api.powerMode.layout({
            action: 'save',
            layout: { version: 1, activeId: panel, panels: [{ id: panel, chatId: id }], preset: 'horizontal' },
            revision: current.stored?.revision ?? 0,
        });
    }, chats);
    assert.equal(seeded.status, 'saved');
    await page.bringToFront();
    await page.goto('http://localhost:3000/chat/');
    await page.getByRole('link', { name: 'Power Mode' }).click();
    await page.getByRole('heading', { name: 'Power Mode' }).waitFor();
    const themeColors = await page.getByRole('main').evaluate((workspace) => {
        const root = document.documentElement;
        const originalTheme = root.className;
        const probe = document.createElement('span');
        probe.style.backgroundColor = 'var(--background)';
        workspace.append(probe);
        try {
            return [false, true].map((dark) => {
                root.classList.toggle('light', !dark);
                root.classList.toggle('dark', dark);
                return {
                    background: getComputedStyle(workspace).backgroundColor,
                    themeBackground: getComputedStyle(probe).backgroundColor,
                    image: getComputedStyle(workspace).backgroundImage,
                };
            });
        } finally {
            root.className = originalTheme;
            probe.remove();
        }
    });
    for (const { background, themeBackground, image } of themeColors) {
        assert.equal(background, themeBackground);
        assert.equal(image, 'none');
    }
    assert.notEqual(themeColors[0].background, themeColors[1].background);
    await page.getByText('Recommended architecture').waitFor();
    await page.getByRole('button', { name: 'Add Chat', exact: true }).click();
    const selector = page.getByRole('textbox', { name: 'Search conversations' });
    await selector.fill('Authentication Design');
    await page.getByRole('button', { name: 'Authentication Design', exact: true }).click();
    await page.getByText('Authentication flow').waitFor();
    const first = page.getByRole('region', { name: 'SaaS Architecture' });
    const second = page.getByRole('region', { name: 'Authentication Design' });
    const composer = first.getByPlaceholder('What would you like to know?');
    await composer.fill('Keep this draft');
    assert.equal(await second.getByPlaceholder('What would you like to know?').inputValue(), '');
    await page.getByRole('button', { name: 'Side by side', exact: true }).click();
    const divider = page.getByRole('separator', { name: 'Resize chat columns' }).first();
    const beforeResize = (await first.boundingBox()).width;
    await divider.focus();
    await divider.press('ArrowRight');
    await page.waitForFunction((width) => {
        return document.querySelector('[aria-label="SaaS Architecture"]').getBoundingClientRect().width !== width;
    }, beforeResize);
    const resizedWidth = (await first.boundingBox()).width;
    await page.waitForFunction(async () => {
        const snapshot = await window.api.powerMode.layout({ action: 'get' });
        return Math.abs((snapshot.stored?.layout.geometry?.columns?.[0] ?? 50) - 50) > 0.5;
    });
    await first.getByRole('button', { name: 'Maximize panel' }).click();
    assert.equal(await second.isVisible(), false);
    await first.getByRole('button', { name: 'Restore panel' }).click();
    assert.equal(await composer.inputValue(), 'Keep this draft');
    if (process.env.COSMO_TEST_SCREENSHOT) {
        await page.screenshot({
            path: process.env.COSMO_TEST_SCREENSHOT,
            scale: 'css',
            style: 'nextjs-portal { display: none }',
        });
    }
    await page.getByRole('button', { name: 'Shortcuts' }).click();
    await page.getByRole('dialog', { name: 'Keyboard Shortcuts' }).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Exit Power Mode' }).click();
    await page.getByRole('link', { name: 'Power Mode' }).click();
    await first.waitFor();
    await second.waitFor();
    assert.ok(Math.abs((await first.boundingBox()).width - resizedWidth) <= 2, 'Dockview divider size was restored');

    assert.equal(await composer.inputValue(), 'Keep this draft');
    await second.getByRole('button', { name: 'Close panel' }).click();
    await second.waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Add Chat', exact: true }).click();
    await page.getByRole('textbox', { name: 'Search conversations' }).fill('Authentication Design');
    await page.getByRole('button', { name: 'Authentication Design', exact: true }).waitFor();
    await page.getByRole('button', { name: 'New chat', exact: true }).click();
    await page.getByRole('region', { name: 'New Chat', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Stacked' }).click();
    await page.waitForFunction(async () => {
        const snapshot = await window.api.powerMode.layout({ action: 'get' });
        return snapshot.stored?.layout.preset === 'vertical';
    });
    await page.reload();
    await page.getByRole('region', { name: 'New Chat', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Stacked' }).getAttribute('aria-pressed'), 'true');
    console.log('Power Mode desktop smoke test passed.');
} finally {
    await browser.close();
}
