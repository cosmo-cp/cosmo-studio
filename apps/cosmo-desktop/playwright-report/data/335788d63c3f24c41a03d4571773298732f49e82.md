# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: cosmo-studio.spec.ts >> Cosmo Studio >> search history box accepts text
- Location: e2e\tests\cosmo-studio.spec.ts:9:3

# Error details

```
Error: locator.fill: Target page, context or browser has been closed
Call log:
  - waiting for getByPlaceholder('Search history...')

```

# Test source

```ts
  1  | import { test, expect } from '../src/fixtures/cdpFixture';
  2  | 
  3  | test.describe('Cosmo Studio', () => {
  4  |   test('main window loads with the sidebar', async ({ page }) => {
  5  |     await expect(page.getByText('Chat').first()).toBeVisible();
  6  |     await expect(page.getByText('Settings')).toBeVisible();
  7  |   });
  8  | 
  9  |   test('search history box accepts text', async ({ page }) => {
  10 |     const search = page.getByPlaceholder('Search history...');
> 11 |     await search.fill('hello');
     |                  ^ Error: locator.fill: Target page, context or browser has been closed
  12 |     await expect(search).toHaveValue('hello');
  13 |   });
  14 | 
  15 |   test('shows the empty chat state', async ({ page }) => {
  16 |     await expect(page.getByText('Start a new Chat', { exact: true })).toBeVisible();
  17 |     // The big button in the middle (it has visible text; the icon button does not)
  18 |     await expect(page.getByText('New Chat', { exact: true })).toBeVisible();
  19 |     // The small icon button at the top of the chat list
  20 |     await expect(page.getByLabel('New Chat')).toBeVisible();
  21 |   });
  22 | 
  23 |   test('New Chat replaces the empty state', async ({ page }) => {
  24 |     await page.getByText('New Chat', { exact: true }).click();
  25 |     // Assumption: the empty-state message goes away once a chat starts
  26 |     await expect(page.getByText('Start a new Chat', { exact: true })).toBeHidden();
  27 |   });
  28 | });
```