# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: apps\cosmo-desktop\e2e\tests\smoke.spec.ts >> Cosmo Studio launches successfully
- Location: apps\cosmo-desktop\e2e\tests\smoke.spec.ts:3:1

# Error details

```
Error: ELECTRON_APP_PATH does not exist: C:\Users\sarth\OneDrive\Desktop\cosmo-studio\apps\cosmo-desktop\e2e\app
```

# Test source

```ts
  1  | import fs from 'fs';
  2  | import path from 'path';
  3  | 
  4  | const ROOT = path.resolve(__dirname, '../..');
  5  | const DUMMY_APP = path.join(ROOT, 'app');
  6  | 
  7  | const configured = (process.env.ELECTRON_APP_PATH ?? '').trim().replace(/^["']|["']$/g, '');
  8  | 
  9  | export const isDummyApp = configured === '';
  10 | 
  11 | export function getLaunchOptions(): { args: string[]; executablePath?: string } {
  12 |   const extra = (process.env.ELECTRON_APP_ARGS ?? '').split(' ').filter(Boolean);
  13 |   const target = isDummyApp? DUMMY_APP: path.isAbsolute(configured)? configured: path.resolve(ROOT, configured);
  14 |   if (!fs.existsSync(target)) {
> 15 |     throw new Error(`ELECTRON_APP_PATH does not exist: ${target}`);
     |           ^ Error: ELECTRON_APP_PATH does not exist: C:\Users\sarth\OneDrive\Desktop\cosmo-studio\apps\cosmo-desktop\e2e\app
  16 |   }
  17 | 
  18 |   // macOS bundle: point at the binary inside it
  19 |   if (target.replace(/\/$/, '').endsWith('.app')) {
  20 |     const dir = path.join(target, 'Contents', 'MacOS');
  21 |     const name = path.basename(target, '.app');
  22 |     const binary = fs.existsSync(path.join(dir, name)) ? name : fs.readdirSync(dir)[0];
  23 |     return { executablePath: path.join(dir, binary), args: extra };
  24 |   }
  25 | 
  26 |   // Source folder or main script: run with this project's Electron
  27 |   if (fs.statSync(target).isDirectory() || /\.(c|m)?js$/.test(target)) {
  28 |     return { args: [target, ...extra] };
  29 |   }
  30 | 
  31 |   // Packaged executable
  32 |   return { executablePath: target, args: extra };
  33 | }
  34 | 
```