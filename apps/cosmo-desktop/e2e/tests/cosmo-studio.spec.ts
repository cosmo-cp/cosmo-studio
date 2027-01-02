import { test, expect } from '../src/fixtures/cdpFixture';

test.describe('Cosmo Studio', () => {
  test('main window loads with the sidebar', async ({ page }) => {
    await expect(page.getByText('Chat').first()).toBeVisible();
    await expect(page.getByText('Settings')).toBeVisible();
  });

  test('search history box accepts text', async ({ page }) => {
    const search = page.getByPlaceholder('Search history...');
    await search.fill('hello');
    await expect(search).toHaveValue('hello');
  });

  test('shows the empty chat state', async ({ page }) => {
    await expect(page.getByText('Start a new Chat', { exact: true })).toBeVisible();
    // The big button in the middle (it has visible text; the icon button does not)
    await expect(page.getByText('New Chat', { exact: true })).toBeVisible();
    // The small icon button at the top of the chat list
    await expect(page.getByLabel('New Chat')).toBeVisible();
  });

  test('New Chat replaces the empty state', async ({ page }) => {
    await page.getByText('New Chat', { exact: true }).click();
    // Assumption: the empty-state message goes away once a chat starts
    await expect(page.getByText('Start a new Chat', { exact: true })).toBeHidden();
  });
});