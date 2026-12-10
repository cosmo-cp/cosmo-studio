import { describe, expect, it } from 'vitest';
import { DiffPreviewIndex, getDiffPreviewRows } from '../file-preview-diff';
import { appendPreviewText, emptyPreviewText } from '../file-preview-text';

// Feed test patches through the same segmented text path that drives the file preview.
function indexPatch(...chunks: string[]) {
    const index = new DiffPreviewIndex();
    const add = index.addRow.bind(index);
    const text = chunks.reduce((previous, chunk, offset) => {
        return appendPreviewText(previous, chunk, offset === chunks.length - 1, undefined, add);
    }, emptyPreviewText);
    return { text: text, diff: index.snapshot(true) };
}

describe('diff preview index', () => {
    it('numbers replacements, context, and later hunks using their source ranges', () => {
        const { text, diff } = indexPatch(
            'diff --git a/report.txt b/report.txt\n--- a/report.txt\n+++ b/report.txt\n@@ -8,3 +12,3 @@ section\n same\n--- removed\n',
            '\\ No newline at end of file\n+++ added\n tail\n@@ -20,0 +28 @@\n+More\n',
        );
        if (!diff) throw new Error('Expected unified diff');
        expect(diff.files).toEqual([{ row: 0, name: 'report.txt' }]);
        expect(getDiffPreviewRows(diff, text.blocks, 4, 11)).toEqual([
            { kind: 'context', oldLine: 8, newLine: 12, text: ' same' },
            { kind: 'deletion', oldLine: 9, newLine: undefined, text: '--- removed' },
            { kind: 'metadata', oldLine: undefined, newLine: undefined, text: '\\ No newline at end of file' },
            { kind: 'addition', oldLine: undefined, newLine: 13, text: '+++ added' },
            { kind: 'context', oldLine: 10, newLine: 14, text: ' tail' },
            { kind: 'hunk', oldLine: undefined, newLine: undefined, text: '@@ -20,0 +28 @@' },
            { kind: 'addition', oldLine: undefined, newLine: 28, text: '+More' },
        ]);
    });

    it('indexes unified file pairs, Git renames, binary changes, and deleted files', () => {
        const { diff } = indexPatch(
            [
                '--- old.txt\t2025-01-01',
                '+++ new.txt\t2025-01-02',
                '@@ -1 +1 @@',
                '-old',
                '+new',
                'diff --git "a/caf\\303\\251" "b/a/caf\\303\\251"',
                'rename from "caf\\303\\251"',
                'rename to "a/caf\\303\\251"',
                'diff --git a/binary b/binary',
                'Binary files a/binary and b/binary differ',
                'diff --git a/trash.txt b/trash.txt',
                'deleted file mode 100644',
                '--- a/trash.txt',
                '+++ /dev/null',
                '@@ -1 +0,0 @@',
                '-gone',
            ].join('\n'),
        );
        expect(diff?.files).toEqual([
            { row: 0, name: 'new.txt' },
            { row: 5, name: 'a/café' },
            { row: 8, name: 'binary' },
            { row: 10, name: 'trash.txt' },
        ]);
        expect(indexPatch('diff --git a/binary b/binary\nBinary files differ').diff?.files).toEqual([
            { row: 0, name: 'binary' },
        ]);
    });

    it('reconstructs a hunk across chunk and sparse index boundaries, including wrapped change rows', () => {
        const prefix = `--- a/file\n+++ b/file\n@@ -1,124 +1,125 @@\n${' context\n'.repeat(124)}`;
        const { text, diff } = indexPatch(`${prefix}+${'x'.repeat(512)}`, `${'y'.repeat(512)}\n`);
        if (!diff) throw new Error('Expected a diff checkpoint');
        expect(getDiffPreviewRows(diff, text.blocks, 127, 130)).toEqual([
            { kind: 'addition', oldLine: undefined, newLine: 125, text: `+${'x'.repeat(511)}` },
            { kind: 'addition', oldLine: undefined, newLine: undefined, text: `x${'y'.repeat(511)}` },
            { kind: 'addition', oldLine: undefined, newLine: undefined, text: 'y' },
        ]);
        expect(
            getDiffPreviewRows(diff, text.blocks, 128, 131).map(({ kind, newLine }) => {
                return { kind: kind, newLine: newLine };
            }),
        ).toEqual([
            { kind: 'addition', newLine: undefined },
            { kind: 'addition', newLine: undefined },
            { kind: undefined, newLine: undefined },
        ]);
    });

    it.each([
        'Ordinary text\n--- heading\n+++ another heading',
        'diff --combined file\n@@@ -1 -1 +1 @@@\n++added',
        'diff --git a/file b/file\n@@ -1,2 +1 @@\n-old\n+new',
        'diff --git a/file b/file\n@@ -1 +1 @@\n context without a matching range\n@@ invalid',
        'diff --git a/file b/file\n@@ -1 +0,0 @@\n+wrong side',
    ])('leaves unsupported or incomplete input in Raw view', (patch) => {
        expect(indexPatch(patch).diff).toBeUndefined();
    });
});
