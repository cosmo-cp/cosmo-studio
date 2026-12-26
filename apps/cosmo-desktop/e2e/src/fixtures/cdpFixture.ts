import { test as base, chromium, Page } from '@playwright/test';
import { spawn, spawnSync, ChildProcess } from 'child_process';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { getLaunchOptions } from '../config/appConfig';

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as net.AddressInfo;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function waitForPort(port: number, timeoutMs: number): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) return;
    } catch { /* not ready yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`App did not open debugging port ${port} in ${timeoutMs}ms`);
}

function killTree(proc: ChildProcess) {
  if (!proc.pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F']);
  } else {
    proc.kill('SIGKILL');
  }
}

export const test = base.extend<{ page: Page }>({
  page: async ({}, use) => {
    const opts = getLaunchOptions();
    const exe = opts.executablePath ?? (require('electron') as unknown as string);
    const port = await freePort();
    // A temporary profile gives every test a clean app (no saved chats or settings)
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cosmo-test-'));

    const proc = spawn(
      exe,
      [...opts.args, `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`],
      { stdio: 'ignore' }
    );

    try {
      await waitForPort(port, 30_000);
      const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
      const context = browser.contexts()[0];

      // Skip the splash screen: wait for the real window
      let page: Page | undefined;
      const end = Date.now() + 60_000;
      while (!page && Date.now() < end) {
        page = context.pages().find((p) => !p.url().includes('splash') && p.url() !== 'about:blank');
        if (!page) await new Promise((r) => setTimeout(r, 500));
      }
      if (!page) throw new Error('Main window did not appear (still on splash?)');
      await page.waitForLoadState('domcontentloaded');

      await use(page);
      await browser.close().catch(() => {});
    } finally {
      killTree(proc);
      try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  },
});

export { expect } from '@playwright/test';