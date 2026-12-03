import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import * as tar from 'tar';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installAcpBinary, uninstallAcpBinary } from './AcpBinaryInstaller';

const target = `${process.platform === 'win32' ? 'windows' : process.platform}-${process.arch === 'arm64' ? 'aarch64' : process.arch === 'x64' ? 'x86_64' : process.arch}`;
describe('installAcpBinary', () => {
    let home: string;
    beforeEach(async () => {
        home = await mkdtemp(path.join(tmpdir(), 'acp-binary-test-'));
        vi.stubEnv('HOME', home);
        vi.stubEnv('USERPROFILE', home);
        expect(homedir()).toBe(home);
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('binary contents')));
    });
    afterEach(async () => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
        await rm(home, { recursive: true, force: true });
    });
    it('downloads a raw executable and checks its digest', async () => {
        const sha256 = createHash('sha256').update('binary contents').digest('hex');
        const installed = await installAcpBinary(
            {
                [target]: { archive: 'https://example.com/agent', cmd: './bin/agent', sha256: sha256, args: ['acp'] },
            },
            'Google Antigravity',
            '1.5.2',
        );
        expect(await readFile(installed.command, 'utf8')).toBe('binary contents');
        expect(installed.args).toEqual(['acp']);
        expect(installed.directory).toBe(path.join(home, '.cosmo-studio', 'acp-agents', 'Google_Antigravity-1.5.2'));
        const reused = await installAcpBinary(
            { [target]: { archive: 'https://example.com/agent', cmd: './bin/agent', sha256: sha256, args: ['acp'] } },
            'Google Antigravity',
            '1.5.2',
        );
        expect(reused.created).toBe(false);
        expect(fetch).toHaveBeenCalledTimes(1);
        await expect(
            installAcpBinary(
                { [target]: { archive: 'https://example.com/other', cmd: 'agent' } },
                'Google Antigravity',
                '1.5.2',
            ),
        ).rejects.toThrow('different contents');
    });

    it('removes only the installed agent directory', async () => {
        const installed = await installAcpBinary(
            { [target]: { archive: 'https://example.com/agent', cmd: 'agent' } },
            'Agent',
            '1.0',
        );
        await uninstallAcpBinary(path.join(home, 'outside'));
        expect(await readFile(installed.command, 'utf8')).toBe('binary contents');
        await uninstallAcpBinary(installed.command);
        await expect(readFile(installed.command)).rejects.toMatchObject({ code: 'ENOENT' });
        await expect(uninstallAcpBinary(installed.command)).resolves.toBeUndefined();
    });
    it('rejects invalid platform, unsafe command, and checksum mismatch', async () => {
        await expect(installAcpBinary({}, 'Agent', '1.0')).rejects.toThrow('No valid ACP binary');
        await expect(
            installAcpBinary({ [target]: { archive: 'https://example.com/a', cmd: '../agent' } }, 'Agent', '1.0'),
        ).rejects.toThrow('Invalid ACP binary');
        await expect(
            installAcpBinary(
                { [target]: { archive: 'https://example.com/a', cmd: 'agent', sha256: '0'.repeat(64) } },
                'Agent',
                '1.0',
            ),
        ).rejects.toThrow('checksum mismatch');
    });

    it('extracts tar.gz archives and keeps their supporting files', async () => {
        const source = path.join(home, 'source');
        await mkdir(source);
        await writeFile(path.join(source, 'agent'), 'executable');
        await writeFile(path.join(source, 'config'), 'support');
        const archive = path.join(home, 'agent.tar.gz');
        await tar.c({ cwd: source, gzip: true, file: archive }, ['agent', 'config']);
        vi.mocked(fetch).mockResolvedValue(new Response(await readFile(archive)));
        const installed = await installAcpBinary(
            {
                [target]: { archive: 'https://example.com/agent.tar.gz', cmd: './agent' },
            },
            'Agent',
            '1.0',
        );
        expect(await readFile(installed.command, 'utf8')).toBe('executable');
        expect(await readFile(path.join(path.dirname(installed.command), 'config'), 'utf8')).toBe('support');
    });

    it.each([
        [
            'zip',
            'UEsDBBQAAAAAAKG4YV0F6eDGBgAAAAYAAAAFAAAAYWdlbnRiaW5hcnlQSwECFAMUAAAAAAChuGFdBengxgYAAAAGAAAABQAAAAAAAAAAAAAAgAEAAAAAYWdlbnRQSwUGAAAAAAEAAQAzAAAAKQAAAAAA',
        ],
        [
            'tar.bz2',
            'QlpoOTFBWSZTWSQLNAMAAGz7gMmAAARAAFWAAAhyoR4gCAggAFRCDQhjQTaNBJFGjRiANMl6xHQgtihCNaziUlpmgQwMUcTsI3dDSiyhkT2gZoqf63twLFVSgiIB0XckU4UJAkCzQDA=',
        ],
    ])('extracts %s distributions', async (extension, fixture) => {
        vi.mocked(fetch).mockResolvedValue(new Response(Buffer.from(fixture, 'base64')));
        const installed = await installAcpBinary(
            {
                [target]: { archive: `https://example.com/agent.${extension}`, cmd: './agent' },
            },
            'Agent',
            '1.0',
        );
        expect(await readFile(installed.command, 'utf8')).toBe('binary');
    });

    it('preserves executable permissions on ZIP helpers without making data executable', async () => {
        const zip = new AdmZip();
        zip.addFile('agent', Buffer.from('agent'), '', 0o755);
        zip.addFile('helper', Buffer.from('helper'), '', 0o755);
        zip.addFile('data', Buffer.from('data'), '', 0o644);
        vi.mocked(fetch).mockResolvedValue(new Response(Uint8Array.from(zip.toBuffer())));
        const installed = await installAcpBinary(
            { [target]: { archive: 'https://example.com/agent.zip', cmd: 'agent' } },
            'Agent',
            '1.0',
        );
        const helper = path.join(installed.directory, 'contents', 'helper');
        const data = path.join(installed.directory, 'contents', 'data');
        expect(await readFile(helper, 'utf8')).toBe('helper');
        expect(await readFile(data, 'utf8')).toBe('data');
        if (process.platform !== 'win32') {
            expect((await stat(helper)).mode & 0o111).toBe(0o111);
            expect((await stat(data)).mode & 0o111).toBe(0);
        }
    });

    it.each(['traversal', 'symlink'])('rejects a ZIP containing %s entries', async (kind) => {
        const zip = new AdmZip();
        const entry = zip.addFile(kind === 'traversal' ? 'xx/agent' : 'agent', Buffer.from('binary'));
        if (kind === 'symlink') entry.header.attr = (0o120777 << 16) >>> 0;
        let bytes = zip.toBuffer();
        if (kind === 'traversal')
            bytes = Buffer.from(bytes.toString('latin1').replaceAll('xx/agent', '../agent'), 'latin1');
        vi.mocked(fetch).mockResolvedValue(new Response(Uint8Array.from(bytes)));
        await expect(
            installAcpBinary({ [target]: { archive: 'https://example.com/agent.zip', cmd: 'agent' } }, 'Agent', '1.0'),
        ).rejects.toThrow('Unsafe ACP archive entry.');
    });
});
