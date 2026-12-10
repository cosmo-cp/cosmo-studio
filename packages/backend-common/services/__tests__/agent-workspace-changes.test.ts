import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { captureAgentWorkspace, getWorkspaceGitDiff, listWorkspaceGitChanges } from '../agent-workspace-changes';

const exec = promisify(execFile);
let repo: string;

// Exercise the same Git commands used against a real agent workspace.
async function git(...args: string[]) {
    return exec(
        'git',
        ['-c', 'user.name=Cosmo Test', '-c', 'user.email=cosmo@example.test', '-c', 'commit.gpgsign=false', ...args],
        { cwd: repo },
    );
}

describe('agent workspace changes', () => {
    beforeEach(async () => {
        repo = await mkdtemp(path.join(tmpdir(), 'cosmo-agent-git-test-'));
    });

    afterEach(async () => {
        await rm(repo, { recursive: true, force: true });
    });

    it('lists staged, unstaged, deleted and untracked files regardless of the last agent turn', async () => {
        await git('init', '--quiet');
        const subdir = path.join(repo, 'workspace');
        await mkdir(subdir);
        await writeFile(path.join(subdir, 'tracked.txt'), 'one\n');
        await writeFile(path.join(subdir, 'deleted.txt'), 'remove me\n');
        await writeFile(path.join(repo, 'outside.txt'), 'outside\n');
        await git('add', '.');
        await git('commit', '--quiet', '-m', 'initial');
        await writeFile(path.join(subdir, 'tracked.txt'), 'one\nstaged\n');
        await git('add', 'workspace/tracked.txt');
        await writeFile(path.join(subdir, 'tracked.txt'), 'one\nstaged\nunstaged\n');
        await unlink(path.join(subdir, 'deleted.txt'));
        await writeFile(path.join(subdir, 'new note.txt'), 'new file\n');
        await writeFile(path.join(repo, 'outside.txt'), 'unrelated\n');

        const files = await listWorkspaceGitChanges(subdir);
        expect(files).toEqual(
            expect.arrayContaining([
                {
                    path: 'workspace/tracked.txt',
                    code: 'MM',
                    additions: 2,
                    deletions: 0,
                    workspacePath: ['tracked.txt'],
                },
                {
                    path: 'workspace/deleted.txt',
                    code: ' D',
                    additions: 0,
                    deletions: 1,
                    workspacePath: ['deleted.txt'],
                },
                { path: 'workspace/new note.txt', code: '??', workspacePath: ['new note.txt'] },
            ]),
        );
        expect(files).toHaveLength(3);
        expect(await getWorkspaceGitDiff(subdir, 'workspace/tracked.txt')).toContain('+staged\n+unstaged');
        expect(await getWorkspaceGitDiff(subdir, 'workspace/new note.txt')).toContain('+new file');
        expect(await getWorkspaceGitDiff(subdir, 'workspace/deleted.txt')).toContain('-remove me');
        expect(await getWorkspaceGitDiff(subdir, 'outside.txt')).toBeNull();
        await writeFile(path.join(subdir, 'tracked.txt'), 'one\n');
        expect(await getWorkspaceGitDiff(subdir, 'workspace/tracked.txt')).toContain('+staged');
    });

    it('reports actual changes to dirty, new, deleted, and committed files during one turn', async () => {
        await git('init', '--quiet');
        await Promise.all([
            writeFile(path.join(repo, 'edited.txt'), 'first\nsecond\n'),
            writeFile(path.join(repo, 'deleted.txt'), 'line\n'),
            writeFile(path.join(repo, 'committed.txt'), 'old\n'),
            writeFile(path.join(repo, '.gitignore'), 'ignored.txt\n'),
        ]);
        await git('add', '.');
        await git('commit', '--quiet', '-m', 'initial');
        await writeFile(path.join(repo, 'edited.txt'), 'first\nlocal edit\n');
        await writeFile(path.join(repo, 'already untracked.txt'), 'untouched\n');
        const compare = await captureAgentWorkspace(repo);
        if (!compare) throw new Error('Expected a Git workspace');
        await Promise.all([
            writeFile(path.join(repo, 'edited.txt'), 'first\nlocal edit\nagent edit\n'),
            writeFile(path.join(repo, 'new file.txt'), 'new\n'),
            writeFile(path.join(repo, 'committed.txt'), 'changed\n'),
            writeFile(path.join(repo, 'ignored.txt'), 'ignored\n'),
            unlink(path.join(repo, 'deleted.txt')),
        ]);
        await git('add', 'committed.txt');
        await git('commit', '--quiet', '-m', 'agent commit');

        const changes = await compare();
        expect(changes).toMatchObject([
            {
                path: 'committed.txt',
                url: expect.stringMatching(/committed\.txt$/),
                additions: 1,
                deletions: 1,
                patch: expect.stringContaining('-old\n+changed'),
            },
            { path: 'deleted.txt', additions: 0, deletions: 1, patch: expect.stringContaining('+++ /dev/null') },
            {
                path: 'edited.txt',
                url: expect.stringMatching(/edited\.txt$/),
                additions: 1,
                deletions: 0,
                patch: expect.stringContaining(' local edit\n+agent edit'),
            },
            {
                path: 'new file.txt',
                url: expect.stringMatching(/new%20file\.txt$/),
                additions: 1,
                deletions: 0,
                patch: expect.stringContaining('--- /dev/null'),
            },
        ]);
        expect(changes[2].patch).not.toContain('+local edit');
    });

    it('skips non-repositories and includes the first commit in an unborn repository', async () => {
        expect(await captureAgentWorkspace(repo)).toBeUndefined();
        await git('init', '--quiet');
        const compare = await captureAgentWorkspace(repo);
        if (!compare) throw new Error('Expected a Git workspace');
        await writeFile(path.join(repo, 'binary.bin'), Buffer.from([0, 1]));
        await git('add', '.');
        await git('commit', '--quiet', '-m', 'first commit');
        expect(await compare()).toEqual([{ path: 'binary.bin', url: expect.stringMatching(/binary\.bin$/) }]);
    });
});
