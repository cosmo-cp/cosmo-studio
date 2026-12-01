import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { chmod, lstat, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import AdmZip from 'adm-zip';
import * as tar from 'tar';
import { z } from 'zod';

const binarySchema = z.object({
    archive: z.url().refine((value) => {
        return new URL(value).protocol === 'https:';
    }),
    cmd: z.string().min(1),
    sha256: z
        .string()
        .regex(/^[a-fA-F0-9]{64}$/)
        .optional(),
    args: z.array(z.string()).optional().default([]),
    env: z.record(z.string(), z.string()).optional().default({}),
});

// Reject archive paths that could escape the isolated installation directory.
function safePath(name: string): boolean {
    const normalized = name.replace(/\\/g, '/');
    return !normalized.startsWith('/') && !/^[a-z]:/i.test(normalized) && !normalized.split('/').includes('..');
}

// Remove only a directory created by the binary installer, never an arbitrary command path.
export async function uninstallAcpBinary(command: string): Promise<void> {
    const root = path.join(homedir(), '.cosmo-studio', 'acp-agents');
    const relative = path.relative(root, command);
    const parts = relative.split(path.sep);
    if (path.isAbsolute(relative) || parts.length < 3 || parts[1] !== 'contents' || parts.includes('..')) return;
    const directory = path.join(root, parts[0]);
    try {
        if (!(await lstat(directory)).isDirectory()) return;
        if (!/^agent-[a-zA-Z0-9]+$/.test(parts[0])) {
            const marker = JSON.parse(await readFile(path.join(directory, '.cosmo-install'), 'utf8')) as {
                name?: unknown;
                version?: unknown;
            };
            if (
                typeof marker.name !== 'string' ||
                typeof marker.version !== 'string' ||
                binaryDirectoryName(marker.name, marker.version) !== parts[0]
            )
                return;
        }
        await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
}

// Keep registry-controlled names within one portable directory component.
function binaryDirectoryName(name: string, version: string): string {
    const sanitize = (value: string) => {
        return value
            .trim()
            .replace(/[^a-zA-Z0-9._-]+/g, '_')
            .replace(/^\.+|\.+$/g, '');
    };
    const safeName = sanitize(name);
    const safeVersion = sanitize(version);
    if (!safeName || !safeVersion) throw new Error('Invalid ACP binary name or version.');
    return `${safeName}-${safeVersion}`;
}

// Download and unpack one platform distribution without starting the agent.
export async function installAcpBinary(distributions: Record<string, unknown>, name: string, version: string) {
    const platform = process.platform === 'win32' ? 'windows' : process.platform;
    const arch = process.arch === 'arm64' ? 'aarch64' : process.arch === 'x64' ? 'x86_64' : process.arch;
    const target = `${platform}-${arch}`;
    const parsed = binarySchema.safeParse(distributions[target]);
    if (!parsed.success) {
        throw new Error(`No valid ACP binary distribution for ${target}.`);
    }
    const binary = parsed.data;
    if (!safePath(binary.cmd) || binary.cmd === '.') {
        throw new Error('Invalid ACP binary command path.');
    }
    const root = path.join(homedir(), '.cosmo-studio', 'acp-agents');
    await mkdir(root, { recursive: true });
    const directory = path.join(root, binaryDirectoryName(name, version));
    const identity = JSON.stringify({
        name: name,
        version: version,
        archive: binary.archive,
        sha256: binary.sha256,
        cmd: binary.cmd,
    });
    const command = path.resolve(directory, 'contents', binary.cmd);
    try {
        if (
            (await lstat(directory)).isDirectory() &&
            (await readFile(path.join(directory, '.cosmo-install'), 'utf8')) === identity &&
            (await stat(command)).isFile()
        ) {
            return { command: command, args: binary.args, env: binary.env, directory: directory, created: false };
        }
        throw new Error('ACP binary installation directory already exists with different contents.');
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        try {
            await lstat(directory);
            throw new Error('ACP binary installation directory is incomplete.');
        } catch (missing) {
            if ((missing as NodeJS.ErrnoException).code !== 'ENOENT') throw missing;
        }
    }
    const temporary = await mkdtemp(path.join(root, '.install-'));
    try {
        const response = await fetch(binary.archive);
        if (!response.ok) {
            throw new Error(`Failed to download ACP binary: ${response.status}`);
        }
        const bytes = Buffer.from(await response.arrayBuffer());
        if (binary.sha256 && createHash('sha256').update(bytes).digest('hex') !== binary.sha256.toLowerCase()) {
            throw new Error('ACP binary checksum mismatch.');
        }
        const name = new URL(binary.archive).pathname.toLowerCase();
        if (/\.(dmg|pkg|deb|rpm|msi|appimage)$/.test(name)) {
            throw new Error('Unsupported ACP binary installer format.');
        }
        const archive = path.join(temporary, '.download');
        const contents = path.join(temporary, 'contents');
        await mkdir(contents);
        await writeFile(archive, bytes);
        if (name.endsWith('.zip')) {
            const zip = new AdmZip(archive);
            for (const entry of zip.getEntries()) {
                if (!safePath(entry.entryName) || ((entry.header.attr >>> 16) & 0o170000) === 0o120000) {
                    throw new Error('Unsafe ACP archive entry.');
                }
            }
            // Bundled helper executables need the permissions recorded in the archive.
            zip.extractAllTo(contents, true, true);
        } else if (/\.(tar\.gz|tgz|tar\.bz2|tbz2)$/.test(name)) {
            const extractor = tar.x({
                cwd: contents,
                strict: true,
                filter: (entryPath, entry) => {
                    if (
                        !safePath(entryPath) ||
                        !('type' in entry) ||
                        !['File', 'Directory', 'OldFile'].includes(entry.type)
                    ) {
                        throw new Error('Unsafe ACP archive entry.');
                    }
                    return true;
                },
            });
            if (/\.(tar\.bz2|tbz2)$/.test(name)) {
                // biome-ignore lint/style/noCommonJs: This dependency requires runtime loading.
                const decompress = require('unbzip2-stream') as () => NodeJS.ReadWriteStream;
                await pipeline(createReadStream(archive), decompress(), extractor);
            } else {
                await pipeline(createReadStream(archive), extractor);
            }
        } else {
            const destination = path.resolve(contents, binary.cmd);
            await mkdir(path.dirname(destination), { recursive: true });
            await writeFile(destination, await readFile(archive));
        }
        const extractedCommand = path.resolve(contents, binary.cmd);
        if (!(await stat(extractedCommand)).isFile()) {
            throw new Error('ACP binary command is not a file.');
        }
        await chmod(extractedCommand, 0o755);
        await rm(archive);
        await writeFile(path.join(temporary, '.cosmo-install'), identity);
        await rename(temporary, directory);
        return { command: command, args: binary.args, env: binary.env, directory: directory, created: true };
    } catch (error) {
        await rm(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
        throw error;
    }
}
