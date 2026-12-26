import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../..');
const DUMMY_APP = path.join(ROOT, 'app');

const configured = (process.env.ELECTRON_APP_PATH ?? '').trim().replace(/^["']|["']$/g, '');

export const isDummyApp = configured === '';

export function getLaunchOptions(): { args: string[]; executablePath?: string } {
  const extra = (process.env.ELECTRON_APP_ARGS ?? '').split(' ').filter(Boolean);
  const target = isDummyApp? DUMMY_APP: path.isAbsolute(configured)? configured: path.resolve(ROOT, configured);
  if (!fs.existsSync(target)) {
    throw new Error(`ELECTRON_APP_PATH does not exist: ${target}`);
  }

  // macOS bundle: point at the binary inside it
  if (target.replace(/\/$/, '').endsWith('.app')) {
    const dir = path.join(target, 'Contents', 'MacOS');
    const name = path.basename(target, '.app');
    const binary = fs.existsSync(path.join(dir, name)) ? name : fs.readdirSync(dir)[0];
    return { executablePath: path.join(dir, binary), args: extra };
  }

  // Source folder or main script: run with this project's Electron
  if (fs.statSync(target).isDirectory() || /\.(c|m)?js$/.test(target)) {
    return { args: [target, ...extra] };
  }

  // Packaged executable
  return { executablePath: target, args: extra };
}
