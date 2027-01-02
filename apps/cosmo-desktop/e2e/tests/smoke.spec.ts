import { test, expect } from '../src/fixtures/cdpFixture';

test('Cosmo Studio launches successfully', async ({ page }) => {
  await expect(page).toHaveTitle('Cosmo Studio');
});