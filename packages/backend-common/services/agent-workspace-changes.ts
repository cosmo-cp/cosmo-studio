import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, mkdtemp, readlink, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import type { StoredAgentFileChange } from 'core/types/AgentFileChange';

const exec = promisify(execFile);
const textLimit = 512 * 1024;
const baselineTextLimit = 16 * 1024 * 1024;
const turnPatchLimit = 4 * 1024 * 1024;

interface FileState {
    fingerprint: string;
    bytes?: Buffer;
    regular: boolean;
}

// Run Git without hooks, external diff drivers, or index refresh writes.
async function git(root: string, args: string[]): Promise<Buffer> {
    const { stdout } = await exec('git', ['-c', 'core.fsmonitor=false', ...args], {
        cwd: root,
        env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_LITERAL_PATHSPECS: '1' },
        encoding: 'buffer',
        maxBuffer: 16 * 1024 * 1024,
        timeout: 10_000,
        windowsHide: true,
    });
    return stdout;
}

// Capture tracked and non-ignored untracked paths, including both sides of renames.
async function workspaceStatus(root: string, scope = '.') {
    const output = await git(root, [
        'status',
        '--porcelain=v1',
        '-z',
        '--no-renames',
        '--untracked-files=all',
        '--',
        scope,
    ]);
    return output
        .toString()
        .split('\0')
        .filter(Boolean)
        .map((line) => {
            return { path: line.slice(3), code: line.slice(0, 2) };
        });
}

// Use the same worktree status for turn snapshots and the live Git sidebar.
async function dirtyPaths(root: string): Promise<string[]> {
    return (await workspaceStatus(root)).map((entry) => {
        return entry.path;
    });
}

// Resolve the repository without allowing a nested workspace to expose sibling files.
async function resolveWorkspaceGit(cwd: string) {
    const workspace = await realpath(cwd);
    const result = await git(workspace, ['rev-parse', '--show-toplevel']).catch((): undefined => {
        return undefined;
    });
    if (!result) return;
    const root = await realpath(result.toString().replace(/\r?\n$/, ''));
    const relative = path.relative(root, workspace);
    if (path.isAbsolute(relative) || relative === '..' || relative.startsWith(`..${path.sep}`)) return;
    const head = (
        await git(root, ['rev-parse', '--verify', '--quiet', 'HEAD']).catch(() => {
            return Buffer.alloc(0);
        })
    )
        .toString()
        .trim();
    return { root: root, scope: relative.split(path.sep).join('/') || '.', head: head };
}

const diffArguments = ['diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--no-color'];

// List pending Git changes and use combined line totals relative to HEAD where available.
export async function listWorkspaceGitChanges(cwd: string) {
    const repo = await resolveWorkspaceGit(cwd);
    if (!repo) return undefined;
    const { root, scope, head } = repo;
    const [files, output] = await Promise.all([
        workspaceStatus(root, scope),
        git(root, [...diffArguments, '--numstat', '-z', head || '--cached', '--', scope]),
    ]);
    const counts = new Map<string, { additions: number; deletions: number }>();
    for (const record of output.toString().split('\0')) {
        const match = /^(\d+)\t(\d+)\t([\s\S]+)$/.exec(record);
        if (match) counts.set(match[3], { additions: Number(match[1]), deletions: Number(match[2]) });
    }
    const uniqueFiles = new Map<string, (typeof files)[number]>();
    for (const file of files) {
        if (file.code !== '??' || !uniqueFiles.has(file.path)) uniqueFiles.set(file.path, file);
    }
    return [...uniqueFiles.values()].map((file) => {
        const relative = scope === '.' ? file.path : file.path.slice(scope.length + 1);
        return { ...file, ...counts.get(file.path), workspacePath: relative.split('/') };
    });
}

// Read a fresh patch for one listed path, with staged-only and untracked paths handled explicitly.
export async function getWorkspaceGitDiff(cwd: string, name: string): Promise<string | null> {
    const repo = await resolveWorkspaceGit(cwd);
    if (!repo) return null;
    const { root, scope, head } = repo;
    const entry = (await workspaceStatus(root, scope)).find((file) => {
        return file.path === name;
    });
    if (!entry) return null;

    if (!head || entry.code === '??') {
        const working = await workingFile(root, name, textLimit);
        if (working?.bytes) {
            const directory = await mkdtemp(path.join(tmpdir(), 'cosmo-workspace-diff-'));
            try {
                const { patch } = await describeChange(directory, name, undefined, working.bytes);
                if (patch) return patch;
            } finally {
                await rm(directory, { recursive: true, force: true });
            }
        }
        if (entry.code === '??') return null;
    }

    if (head) {
        const patch = await git(root, [...diffArguments, head, '--', name]);
        if (patch.length) return patch.toString();
    }
    // A staged edit can be canceled out by an unstaged edit in the combined diff.
    const staged = await git(root, [...diffArguments, '--cached', '--', name]);
    return staged.toString() || null;
}

// Fingerprint even large and binary files, retaining only bounded data for text statistics.
async function workingFile(root: string, name: string, retain: number): Promise<FileState | undefined> {
    const file = path.resolve(root, name);
    const relative = path.relative(root, file);
    if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return;
    try {
        const info = await lstat(file);
        if (info.isSymbolicLink()) return { fingerprint: `link:${await readlink(file)}`, regular: false };
        if (!info.isFile() || (await realpath(file)) !== file) return;
        const hash = createHash('sha256');
        const chunks: Buffer[] = [];
        const limit = Math.min(textLimit, retain);
        let length = 0;
        for await (const part of createReadStream(file)) {
            const chunk = part as Buffer;
            hash.update(chunk);
            length += chunk.length;
            if (length <= limit) chunks.push(chunk);
            else chunks.length = 0;
        }
        return {
            fingerprint: `${Boolean(info.mode & 0o111)}:${hash.digest('hex')}`,
            bytes: length <= limit ? Buffer.concat(chunks) : undefined,
            regular: true,
        };
    } catch (error) {
        if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return;
        throw error;
    }
}

// Resolve the original blob only for a path that started clean and changed during the turn.
async function committedFile(root: string, head: string, name: string): Promise<FileState | undefined> {
    const entry = (await git(root, ['ls-tree', '-z', head, '--', name])).toString();
    const match = /^(100644|100755|120000) blob ([a-f\d]+)\t/.exec(entry);
    if (!match) return;
    const [, mode, oid] = match;
    const size = Number((await git(root, ['cat-file', '-s', oid])).toString());
    if (size > textLimit) return { fingerprint: '', regular: mode !== '120000' };
    const bytes = await git(root, ['cat-file', 'blob', oid]);
    if (mode === '120000') return { fingerprint: `link:${bytes.toString()}`, regular: false };
    return {
        fingerprint: `${mode === '100755'}:${createHash('sha256').update(bytes).digest('hex')}`,
        bytes: bytes,
        regular: true,
    };
}

// Capture the patch and line totals against the actual contents at the start of the turn.
async function describeChange(
    directory: string,
    name: string,
    before?: Buffer,
    after?: Buffer,
): Promise<Pick<StoredAgentFileChange, 'patch' | 'additions' | 'deletions'>> {
    if (before?.includes(0) || after?.includes(0)) return {};
    await Promise.all([
        writeFile(path.join(directory, 'before'), before ?? ''),
        writeFile(path.join(directory, 'after'), after ?? ''),
    ]);
    let output: Buffer;
    try {
        output = await git(directory, [
            'diff',
            '--no-index',
            '--no-ext-diff',
            '--no-textconv',
            '--numstat',
            '--patch',
            '--no-color',
            '--',
            'before',
            'after',
        ]);
    } catch (error) {
        if (
            !(
                error instanceof Error &&
                'code' in error &&
                error.code === 1 &&
                'stdout' in error &&
                Buffer.isBuffer(error.stdout)
            )
        )
            return {};
        output = error.stdout;
    }
    const match = /^(\d+)\t(\d+)\t/.exec(output.toString());
    if (!match) return {};
    const stats = { additions: Number(match[1]), deletions: Number(match[2]) };
    try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(output);
        const hunk = text.indexOf('\n@@ ');
        if (hunk < 0) return stats;
        const label = name.replace(/[\r\n\t]/g, ' ');
        const oldPath = before ? `a/${label}` : '/dev/null';
        const newPath = after ? `b/${label}` : '/dev/null';
        return {
            ...stats,
            patch: `diff --git a/${label} b/${label}\n--- ${oldPath}\n+++ ${newPath}${text.slice(hunk)}`,
        };
    } catch {
        return stats;
    }
}

// Use the working-tree baseline, so pre-existing edits only count if this turn changes them again.
export async function captureAgentWorkspace(
    cwd: string,
): Promise<(() => Promise<StoredAgentFileChange[]>) | undefined> {
    try {
        const root = await realpath(
            (await git(cwd, ['rev-parse', '--show-toplevel'])).toString().replace(/\r?\n$/, ''),
        );
        const head = (
            await git(root, ['rev-parse', '--verify', '--quiet', 'HEAD']).catch(() => {
                return Buffer.alloc(0);
            })
        )
            .toString()
            .trim();
        const before = new Map<string, FileState | undefined>();
        let remaining = baselineTextLimit;
        for (const name of await dirtyPaths(root)) {
            const state = await workingFile(root, name, remaining);
            before.set(name, state);
            remaining -= state?.bytes?.length ?? 0;
        }

        return async () => {
            const directory = await mkdtemp(path.join(tmpdir(), 'cosmo-git-stats-'));
            try {
                const paths = new Set([...before.keys(), ...(await dirtyPaths(root))]);
                const tracked = head
                    ? await git(root, [
                          'diff',
                          '--no-ext-diff',
                          '--no-textconv',
                          '--no-renames',
                          '--name-only',
                          '-z',
                          head,
                          '--',
                      ])
                    : await git(root, ['ls-files', '-z']);
                for (const name of tracked.toString().split('\0').filter(Boolean)) paths.add(name);
                const changes: StoredAgentFileChange[] = [];
                let patchBytesRemaining = turnPatchLimit;
                for (const name of [...paths].sort()) {
                    const [old, current] = await Promise.all([
                        before.has(name) || !head ? before.get(name) : committedFile(root, head, name),
                        workingFile(root, name, textLimit),
                    ]);
                    if (old?.fingerprint === current?.fingerprint) continue;
                    const { patch, ...stats } =
                        (!old || old.bytes) && (!current || current.bytes)
                            ? await describeChange(directory, name, old?.bytes, current?.bytes)
                            : {};
                    const patchSize = patch ? Buffer.byteLength(patch) : 0;
                    const retainPatch = Boolean(patch) && patchSize <= patchBytesRemaining;
                    if (retainPatch) patchBytesRemaining -= patchSize;
                    changes.push({
                        path: name,
                        ...(current?.regular && { url: pathToFileURL(path.join(root, name)).href }),
                        ...stats,
                        ...(retainPatch && { patch: patch }),
                    });
                }
                return changes;
            } finally {
                await rm(directory, { recursive: true, force: true });
            }
        };
    } catch {
        return undefined;
    }
}
