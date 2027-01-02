import { Locator, Page } from '@playwright/test';

/** Page object for the dummy app. Copy this pattern for your own screens. */
export class HomePage {
  readonly heading: Locator;
  readonly nameInput: Locator;
  readonly greetButton: Locator;
  readonly greeting: Locator;

  constructor(page: Page) {
    this.heading = page.getByRole('heading', { level: 1 });
    this.nameInput = page.getByLabel('Your name');
    this.greetButton = page.getByRole('button', { name: 'Greet' });
    this.greeting = page.getByTestId('greeting');
  }

  async greet(name: string): Promise<void> {
    await this.nameInput.fill(name);
    await this.greetButton.click();
  }
}
