import { describe, expect, it } from 'vitest';
import type { WorkspaceMemoryDetail } from '../../types/workspace-memory';
import { formatExportMarkdown, proposeExportFilename, sanitizeExportMarkdownText } from './markdown';

describe('workspace-memory safe Markdown export (WM-11)', () => {
    it('escapes HTML, neutralizes unsafe schemes, strips secret params, and removes local absolute paths', () => {
        const input = [
            'Hello <script>alert(1)</script> world',
            'Bad [click](javascript:alert(1)) and [img](data:text/html;base64,abc)',
            'Safe [docs](https://example.com/guide?token=supersecret123&page=2)',
            'POSIX /Users/alice/secret/project/file.ts and Win C:\\Users\\alice\\repo\\secret.env',
            'UNC \\\\fileserver\\share\\private\\notes.txt',
        ].join('\n');

        const sanitized = sanitizeExportMarkdownText(input);
        expect(sanitized).not.toContain('<script>');
        expect(sanitized).toContain('&lt;script&gt;');
        expect(sanitized).not.toContain('javascript:');
        expect(sanitized).not.toContain('data:text/html');
        expect(sanitized).not.toContain('supersecret123');
        expect(sanitized).toContain('[redacted]');
        expect(sanitized).not.toContain('/Users/alice/secret');
        expect(sanitized).not.toContain('C:\\Users\\alice');
        expect(sanitized).not.toContain('\\\\fileserver\\share');
    });

    it('formats active, archived, and superseded entries with provenance and statuses', () => {
        const entries: WorkspaceMemoryDetail[] = [
            {
                id: '11111111-1111-4111-8111-111111111111',
                kind: 'decision',
                status: 'superseded',
                title: 'Old DB choice',
                origin: 'manual',
                version: 2,
                sequence: 1,
                createdAt: '2026-12-18T10:00:00.000Z',
                updatedAt: '2026-12-19T10:00:00.000Z',
                successorId: '22222222-2222-4222-8222-222222222222',
                body: { statement: 'Use SQLite.', rationale: 'Simple setup.' },
                sources: [
                    {
                        ordinal: 0,
                        kind: 'chat_message',
                        availability: 'unavailable',
                        unavailableReason: 'deleted',
                        capturedAt: '2026-12-18T10:00:00.000Z',
                        chatId: '33333333-3333-4333-8333-333333333333',
                        messageId: '44444444-4444-4444-8444-444444444444',
                    },
                ],
            },
            {
                id: '22222222-2222-4222-8222-222222222222',
                kind: 'handover',
                status: 'archived',
                title: 'Friday handover',
                origin: 'assisted',
                version: 1,
                sequence: 2,
                createdAt: '2026-12-20T18:00:00.000Z',
                updatedAt: '2026-12-20T18:00:00.000Z',
                body: {
                    completed: 'Shipped PR 1.',
                    blockers: 'Pending review.',
                    nextStep: 'Start PR 2.',
                },
                sources: [],
            },
        ];

        const md = formatExportMarkdown(
            {
                workspaceName: 'My App',
                revision: 4,
                entryCount: 2,
                exportedAt: '2026-12-21T09:00:00.000Z',
                scope: 'all',
            },
            entries,
        );

        expect(md).toContain('# Workspace Memory Export — My App');
        expect(md).toContain('Collection Revision:** 4');
        expect(md).toContain('**Status:** superseded');
        expect(md).toContain('**Superseded By:** `22222222-2222-4222-8222-222222222222`');
        expect(md).toContain('reason: deleted');
        expect(md).toContain('**Status:** archived');
        expect(md).toContain('**Origin:** assisted');
        expect(md).toContain('### Suggested Next Step');
    });

    it('creates portable safe filenames across operating systems', () => {
        expect(proposeExportFilename('My Project: v2/beta')).toBe('workspace-memory-my-project-v2-beta.md');
        expect(proposeExportFilename('Repo', 'Friday Handover! #1')).toBe('workspace-memory-repo-friday-handover-1.md');
        expect(proposeExportFilename('***')).toBe('workspace-memory-memory.md');
    });
});
