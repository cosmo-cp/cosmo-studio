import { test as base, _electron as electron, ElectronApplication, Page } from '@playwright/test';
import { getLaunchOptions } from '../config/appConfig';

type Fixtures = {
  electronApp: ElectronApplication;
  page: Page;
};

export const test = base.extend<Fixtures>({
  // A fresh app instance for every test
  electronApp: async ({}, use) => {
    const app = await electron.launch({ ...getLaunchOptions(), timeout: 30_000 });
    await use(app);
    await app.close();
  },

  // The app's first window, with a trace and screenshot kept on failure
  page: async ({ electronApp }, use, testInfo) => {
    const page = await electronApp.firstWindow();
    await page.waitForLoadState('domcontentloaded');
    const tracing = electronApp.context().tracing;
    await tracing.start({ screenshots: true, snapshots: true });

    await use(page);

    if (testInfo.status !== testInfo.expectedStatus) {
      const trace = testInfo.outputPath('trace.zip');
      await tracing.stop({ path: trace });
      await testInfo.attach('trace', { path: trace, contentType: 'application/zip' });
      if (!page.isClosed()) {
        await testInfo.attach('screenshot', { body: await page.screenshot(), contentType: 'image/png' });
      }
    } else {
      await tracing.stop();
    }
  },
});

export { expect } from '@playwright/test';
