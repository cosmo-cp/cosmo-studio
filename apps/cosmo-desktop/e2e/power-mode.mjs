import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const endpoint = process.env.COSMO_TEST_CDP ?? 'http://127.0.0.1:9338';
const longTitle = 'Authentication Design for Multi-Tenant Applications with OpenID Connect';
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
    await page.waitForFunction(() => {
        return typeof window.api?.powerMode?.layout === 'function';
    });
    const existingChats = await page.evaluate(() => {
        return window.api.chat.getAllChats(null);
    });
    assert.equal(existingChats.length, 0, 'Start Electron with a fresh Power Mode smoke-test database');
    const initial = await page.evaluate(() => {
        return window.api.powerMode.layout({ action: 'get' });
    });
    assert.equal(initial.stored, null, 'Start Electron with an empty Power Mode layout store');
    const chats = await page.evaluate(async (longTitle) => {
        const examples = [
            {
                title: 'SaaS Architecture',
                prompt: 'What should I consider when designing a multi-tenant SaaS platform?',
                response:
                    '**Recommended architecture**\n\nSeparate the application services, identity provider, and data layer.\n\n1. Identify the tenant at the gateway.\n2. Enforce tenant scope at every data access point.\n3. Measure usage and latency per tenant.',
            },
            {
                title: longTitle,
                prompt: 'How can we use OpenID Connect for tenant-aware authentication?',
                response:
                    '**Authentication flow**\n\nUse Authorization Code with PKCE for interactive sign-in. Validate the issuer and audience before reading tenant claims.\n\nKeep tenant membership and authorization checks in the application service.',
            },
        ];
        return Promise.all(
            examples.map(async ({ title, prompt, response }) => {
                const chat = await window.api.chat.createChat({ title: title });
                await window.api.message.save({ chatId: chat.id, role: 'user', text: prompt });
                await window.api.message.save({ chatId: chat.id, role: 'assistant', text: response });
                await window.api.chat.updateChat(chat.id, { title: title });
                return chat.id;
            }),
        );
    }, longTitle);
    const seeded = await page.evaluate(async ([id]) => {
        await window.api.chat.updateSelectedChat(id);
        const current = await window.api.powerMode.layout({ action: 'get' });
        const panel = crypto.randomUUID();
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
    await page.getByText('Recommended architecture').waitFor();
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
                    canvas: getComputedStyle(workspace.querySelector('.power-mode-canvas')).backgroundImage,
                    chat: getComputedStyle(workspace.querySelector('section[aria-label="SaaS Architecture"]'))
                        .backgroundColor,
                    add: getComputedStyle(workspace.querySelector('button[aria-label="Add Chat"]')).backgroundColor,
                };
            });
        } finally {
            root.className = originalTheme;
            probe.remove();
        }
    });
    for (const { background, themeBackground, canvas, chat, add } of themeColors) {
        assert.equal(background, themeBackground);
        assert.match(canvas, /^linear-gradient\(/);
        assert.equal(chat, themeBackground);
        assert.notEqual(add, chat);
    }
    assert.notEqual(themeColors[0].background, themeColors[1].background);
    assert.notEqual(themeColors[0].canvas, themeColors[1].canvas);
    assert.notEqual(themeColors[0].add, themeColors[1].add);
    await page.getByRole('button', { name: 'Add Chat', exact: true }).click();
    const selector = page.getByRole('textbox', { name: 'Search conversations' });
    const openChat = page
        .getByRole('button', { name: 'SaaS Architecture', exact: true })
        .and(page.locator('[aria-disabled="true"]'));
    await openChat.hover();
    await page.getByRole('tooltip', { name: 'Chat already opened' }).waitFor();
    if (process.env.COSMO_HISTORY_SCREENSHOT) {
        await page.screenshot({
            path: process.env.COSMO_HISTORY_SCREENSHOT,
            scale: 'css',
            style: 'nextjs-portal { display: none }',
        });
    }
    await selector.fill('Authentication Design');
    await page.getByRole('button', { name: longTitle, exact: true }).click();
    await page.getByText('Authentication flow').waitFor();
    const first = page.getByRole('region', { name: 'SaaS Architecture' });
    const second = page.getByRole('region', { name: longTitle });
    const composer = first.getByPlaceholder('What would you like to know?');
    await composer.fill('Keep this draft');
    assert.equal(await second.getByPlaceholder('What would you like to know?').inputValue(), '');
    await page.getByRole('button', { name: 'Side by side', exact: true }).click();
    const originalViewport = await page.evaluate(() => {
        return { width: innerWidth, height: innerHeight };
    });
    await page.setViewportSize({ width: 800, height: 900 });
    await page.waitForFunction((title) => {
        const panel = [...document.querySelectorAll('section')].find((section) => {
            return section.ariaLabel === title;
        });
        return panel?.getBoundingClientRect().width <= 380;
    }, longTitle);
    const title = second.getByRole('button', { name: longTitle, exact: true });
    const rename = second.getByRole('button', { name: 'Rename conversation' });
    const more = second.getByRole('button', { name: 'More options' });
    const panelActions = ['Move panel earlier', 'Maximize panel', 'Close panel'].map((name) => {
        return second.getByRole('button', { name: name });
    });
    await assertControlBounds(second, [title, rename, more, ...panelActions]);
    await rename.click();
    const titleInput = second.getByRole('textbox', { name: 'Conversation title' });
    await assertControlBounds(second, [
        titleInput,
        second.getByRole('button', { name: 'Save title' }),
        second.getByRole('button', { name: 'Cancel editing' }),
        more,
        ...panelActions,
    ]);
    await titleInput.press('Escape');
    await more.click();
    await page.getByRole('menuitem', { name: 'Search' }).click();
    const search = second.getByPlaceholder('Search in conversation...');
    await search.fill('Authorization');
    await second.getByText(/^1 of [1-9]\d*$/).waitFor();
    await assertControlBounds(second, [
        title,
        rename,
        ...panelActions,
        search,
        ...['Previous match', 'Next match', 'Close search'].map((name) => {
            return second.getByRole('button', { name: name });
        }),
    ]);
    if (process.env.COSMO_TEST_SCREENSHOT) {
        await page.screenshot({
            path: process.env.COSMO_TEST_SCREENSHOT,
            scale: 'css',
            style: 'nextjs-portal { display: none }',
        });
    }
    await search.press('Escape');
    await page.setViewportSize(originalViewport);
    const divider = page.getByRole('separator', { name: 'Resize chat columns' }).first();
    const beforeResize = (await first.boundingBox()).width;
    await divider.focus();
    await divider.press('ArrowRight');
    await page.waitForFunction((width) => {
        return document.querySelector('[aria-label="SaaS Architecture"]').getBoundingClientRect().width !== width;
    }, beforeResize);
    const resizedWidth = (await first.boundingBox()).width;
    await page.getByText('Saved', { exact: true }).waitFor();
    const resized = await page.evaluate(() => {
        return window.api.powerMode.layout({ action: 'get' });
    });
    assert.ok(Math.abs((resized.stored?.layout.geometry?.columns?.[0] ?? 50) - 50) > 0.5);
    await first.getByRole('button', { name: 'Maximize panel' }).click();
    assert.equal(await second.isVisible(), false);
    await first.getByRole('button', { name: 'Restore panel' }).click();
    assert.equal(await composer.inputValue(), 'Keep this draft');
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
    await page.getByRole('button', { name: longTitle, exact: true }).waitFor();
    await page.getByRole('button', { name: 'New chat', exact: true }).click();
    await page.getByRole('region', { name: 'New Chat', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Stacked' }).click();
    await page.getByText('Saved', { exact: true }).waitFor();
    const stacked = await page.evaluate(() => {
        return window.api.powerMode.layout({ action: 'get' });
    });
    assert.equal(stacked.stored?.layout.preset, 'vertical');
    await page.reload();
    await page.getByRole('region', { name: 'New Chat', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Stacked' }).getAttribute('aria-pressed'), 'true');
    console.log('Power Mode desktop smoke test passed.');
} finally {
    await browser.close();
}

// Measure the rendered controls so clipped or overlapping hit targets fail the smoke test.
async function assertControlBounds(panel, controls) {
    const bounds = await panel.boundingBox();
    assert.ok(bounds, 'Expected a visible chat panel');
    const boxes = await Promise.all(
        controls.map((control) => {
            return control.boundingBox();
        }),
    );
    for (const [index, box] of boxes.entries()) {
        assert.ok(box && box.width > 0 && box.height > 0, `Expected visible control ${index}`);
        assert.ok(box.x >= bounds.x && box.x + box.width <= bounds.x + bounds.width, `Control ${index} is clipped`);
        for (const [previousIndex, previous] of boxes.slice(0, index).entries()) {
            const overlaps =
                box.x < previous.x + previous.width &&
                previous.x < box.x + box.width &&
                box.y < previous.y + previous.height &&
                previous.y < box.y + box.height;
            assert.ok(!overlaps, `Controls ${previousIndex} and ${index} overlap`);
        }
    }
}
