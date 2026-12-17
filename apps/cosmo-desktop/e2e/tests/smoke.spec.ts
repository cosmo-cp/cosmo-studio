import { test, expect } from '../src/fixtures/electronFixture';

// Generic checks that should work with any Electron app
test('app launches and shows a window', async ({ electronApp, page }) => {
  const name = await electronApp.evaluate(({ app }) => app.getName());
  console.log(`App: ${name}, window title: ${await page.title()}`);
  await expect(page.locator('body')).toBeVisible();
});
