import { getPreviewRows, type PreviewTextBlock } from './file-preview-text';

const checkpointInterval = 128;

type DiffKind = 'addition' | 'deletion' | 'context' | 'hunk' | 'file' | 'metadata' | 'invalid';

interface Hunk {
    oldLine: number;
    newLine: number;
    oldRemaining: number;
    newRemaining: number;
}

interface Cursor {
    hunk?: Hunk;
    kind?: DiffKind;
}

interface DiffFile {
    row: number;
    name: string;
}

export interface PreviewDiff {
    files: readonly DiffFile[];
    checkpoints: ReadonlyMap<number, Cursor>;
    lineWidth: number;
}

// Read both source ranges, including the zero-length ranges used for added and deleted files.
function parseHunk(text: string): Hunk | undefined {
    const range = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?: |$)/.exec(text);
    if (!range) return;
    const [, oldStart, oldCount = '1', newStart, newCount = '1'] = range;
    const oldLine = Number(oldStart);
    const newLine = Number(newStart);
    const oldRemaining = Number(oldCount);
    const newRemaining = Number(newCount);
    if (!Number.isSafeInteger(oldLine + oldRemaining) || !Number.isSafeInteger(newLine + newRemaining)) return;
    return { oldLine: oldLine, newLine: newLine, oldRemaining: oldRemaining, newRemaining: newRemaining };
}

// Advance only the sides consumed by a unified-diff line. Continuations preserve the preceding classification.
function classifyRow(cursor: Cursor, text: string): DiffKind | undefined {
    const { hunk } = cursor;
    if (text === '\\ No newline at end of file') return 'metadata';
    if (hunk) {
        const prefix = text[0];
        const old = prefix === '-' || prefix === ' ';
        const next = prefix === '+' || prefix === ' ';
        if ((!old && !next) || (old && !hunk.oldRemaining) || (next && !hunk.newRemaining)) {
            return 'invalid';
        }
        if (old) {
            hunk.oldLine++;
            hunk.oldRemaining--;
        }
        if (next) {
            hunk.newLine++;
            hunk.newRemaining--;
        }
        if (!hunk.oldRemaining && !hunk.newRemaining) cursor.hunk = undefined;
        return prefix === '+' ? 'addition' : prefix === '-' ? 'deletion' : 'context';
    }
    if (!text) return undefined;
    if (text.startsWith('@@')) {
        const range = parseHunk(text);
        if (!range) return 'invalid';
        if (range.oldRemaining || range.newRemaining) cursor.hunk = range;
        return 'hunk';
    }
    if (/^(diff --git |--- |\+\+\+ )/.test(text)) return 'file';
    if (
        /^(index |old mode |new mode |new file mode |deleted file mode |(?:rename|copy) (?:from|to) |(?:dis)?similarity index |Binary files |GIT binary patch$)/.test(
            text,
        )
    ) {
        return 'metadata';
    }
    return undefined;
}

// Keep wrapped change rows styled without advancing their source line numbers again.
function advance(cursor: Cursor, text: string, continued: boolean): DiffKind | undefined {
    if (!continued) cursor.kind = classifyRow(cursor, text);
    return cursor.kind;
}

// Keep the path label readable while leaving the original patch text intact in both views.
function pathLabel(path: string, stripPrefix = true): string {
    const quoted = /^"((?:\\.|[^"\\])*)"/.exec(path);
    const name = quoted
        ? quoted[1].replace(/(?:\\[0-7]{3})+|\\["\\]/g, (escaped) => {
              if (escaped.length === 2) return escaped[1];
              const octets = escaped
                  .slice(1)
                  .split('\\')
                  .map((octet) => {
                      return Number.parseInt(octet, 8);
                  });
              return new TextDecoder().decode(Uint8Array.from(octets));
          })
        : path.split('\t', 1)[0];
    return stripPrefix ? name.replace(/^[ab]\//, '') : name;
}

// Index only navigation entries and sparse parser checkpoints alongside the existing text buffer.
export class DiffPreviewIndex {
    private readonly cursor: Cursor = {};
    private readonly checkpoints = new Map<number, Cursor>();
    private readonly files: DiffFile[] = [];
    private pendingOldFile?: DiffFile;
    private gitFile?: DiffFile;
    private hasGitHeader = false;
    private hasHunk = false;
    private invalid = false;
    private lineWidth = 3;

    // Recognize file headers outside hunk bodies so changed text can never create a picker entry.
    addRow(text: string, row: number, continued: boolean): void {
        if (this.invalid) return;
        const { hunk, kind } = this.cursor;
        if (row % checkpointInterval === 0 && (hunk || continued)) {
            this.checkpoints.set(row, { hunk: hunk ? { ...hunk } : undefined, kind: kind });
        }
        if (continued) return;
        if (hunk) {
            this.invalid = advance(this.cursor, text, false) === 'invalid';
            return;
        }

        if (/^diff --(?:cc|combined) /.test(text)) {
            this.invalid = true;
            return;
        }
        if (text.startsWith('diff --git ')) {
            const paths = text.slice(11);
            const pair = / (?:"?b\/)/.exec(paths);
            const samePath = /^a\/(.+) b\/\1$/.exec(paths);
            const name = samePath?.[1] ?? pathLabel(pair ? paths.slice(pair.index + 1) : paths);
            this.gitFile = { row: row, name: name };
            this.files.push(this.gitFile);
            this.hasGitHeader = true;
        } else if (this.pendingOldFile && text.startsWith('+++ ')) {
            const next = pathLabel(text.slice(4));
            const name = next === '/dev/null' ? this.pendingOldFile.name : next;
            if (this.gitFile) this.gitFile.name = name;
            else this.files.push({ row: this.pendingOldFile.row, name: name });
        } else if (this.gitFile && /^(?:rename|copy) to /.test(text)) {
            const to = text.indexOf(' to ');
            this.gitFile.name = pathLabel(text.slice(to + 4), false);
        }
        this.pendingOldFile = text.startsWith('--- ') ? { row: row, name: pathLabel(text.slice(4)) } : undefined;

        const kindAtRow = advance(this.cursor, text, false);
        if (kindAtRow === 'hunk' && this.files.length) {
            this.hasHunk = true;
            const range = this.cursor.hunk;
            if (range) {
                const lastLine = Math.max(range.oldLine + range.oldRemaining, range.newLine + range.newRemaining);
                this.lineWidth = Math.max(this.lineWidth, String(lastLine).length);
            }
        }
        if (kindAtRow === 'invalid' && this.files.length) this.invalid = true;
        // Hunk-like text before a recognized patch header is ordinary preamble.
        if (!this.files.length) this.cursor.hunk = undefined;
    }

    // Fall back to Raw for combined or malformed patches and truncated hunks.
    snapshot(done: boolean): PreviewDiff | undefined {
        if (this.invalid || (done && this.cursor.hunk) || (!this.hasGitHeader && !this.hasHunk)) return;
        return {
            files: this.files.map((file) => {
                return { ...file };
            }),
            checkpoints: this.checkpoints,
            lineWidth: this.lineWidth,
        };
    }
}

// Reconstruct visible line numbers from the nearest checkpoint without storing metadata for every line.
export function getDiffPreviewRows(diff: PreviewDiff, blocks: PreviewTextBlock[], from: number, to: number) {
    const start = Math.floor(from / checkpointInterval) * checkpointInterval;
    const firstFileRow = diff.files[0].row;
    const checkpoint = diff.checkpoints.get(start);
    const cursor: Cursor = { hunk: checkpoint?.hunk ? { ...checkpoint.hunk } : undefined, kind: checkpoint?.kind };
    return getPreviewRows(blocks, start, to)
        .map((row, index) => {
            const oldLine = cursor.hunk?.oldLine;
            const newLine = cursor.hunk?.newLine;
            const continued = row.line === undefined;
            const kind = start + index >= firstFileRow ? advance(cursor, row.text, continued) : undefined;
            return {
                text: row.text,
                kind: kind,
                oldLine: !continued && (kind === 'deletion' || kind === 'context') ? oldLine : undefined,
                newLine: !continued && (kind === 'addition' || kind === 'context') ? newLine : undefined,
            };
        })
        .slice(from - start);
}
