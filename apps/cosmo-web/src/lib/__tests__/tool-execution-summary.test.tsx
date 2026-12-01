import type { UIMessage } from 'ai';
import { describe, expect, it } from 'vitest';
import {
    classifyToolExecution,
    extractFilePaths,
    groupMessageParts,
    isToolPart,
    normalizeToolPart,
    summarizeToolGroup,
} from '../tool-execution-summary';

describe('tool-execution-summary', () => {
    it('identifies static and dynamic tool parts', () => {
        expect(isToolPart({ type: 'text', text: 'hello' })).toBe(false);
        expect(isToolPart({ type: 'step-start' })).toBe(false);
        expect(
            isToolPart({
                type: 'dynamic-tool',
                toolCallId: 'c1',
                toolName: 'readFile',
                state: 'input-available',
                input: {},
            }),
        ).toBe(true);
        expect(
            isToolPart({
                type: 'tool-webSearch',
                toolCallId: 'c2',
                state: 'output-available',
                input: { query: 'cosmo' },
                output: {},
            } as unknown as UIMessage['parts'][number]),
        ).toBe(true);
    });

    it('unwraps ACP dynamic tool payloads and handles static tool parts', () => {
        const acpPart = {
            type: 'dynamic-tool',
            toolCallId: 'acp-1',
            toolName: 'acp.acp_provider_agent_dynamic_tool',
            state: 'output-available',
            input: {
                toolCallId: 'acp-1',
                toolName: 'Read src/app.ts',
                args: { path: 'src/app.ts' },
            },
            output: 'content',
        } as UIMessage['parts'][number];

        const normalizedAcp = normalizeToolPart(acpPart as Parameters<typeof normalizeToolPart>[0], 0);
        expect(normalizedAcp.displayName).toBe('Read src/app.ts');
        expect(normalizedAcp.toolInput).toEqual({ path: 'src/app.ts' });
        expect(normalizedAcp.category).toBe('read');
        expect(normalizedAcp.filePaths).toEqual(['src/app.ts']);

        const stringifiedAcpPart = {
            type: 'dynamic-tool',
            toolCallId: 'acp-2',
            toolName: 'acp.acp_provider_agent_dynamic_tool',
            state: 'input-streaming',
            input: JSON.stringify({ toolName: 'Run pnpm test', args: { command: 'pnpm test' } }),
        } as UIMessage['parts'][number];
        const normalizedStr = normalizeToolPart(stringifiedAcpPart as Parameters<typeof normalizeToolPart>[0], 1);
        expect(normalizedStr.displayName).toBe('Run pnpm test');
        expect(normalizedStr.category).toBe('command');

        const staticPart = {
            type: 'tool-webSearch',
            toolCallId: 'static-1',
            state: 'output-available',
            input: { query: 'vitest' },
            output: [],
        } as unknown as UIMessage['parts'][number];
        const normalizedStatic = normalizeToolPart(staticPart as Parameters<typeof normalizeToolPart>[0], 2);
        expect(normalizedStatic.rawToolName).toBe('webSearch');
        expect(normalizedStatic.displayName).toBe('webSearch');
        expect(normalizedStatic.category).toBe('tool');

        const invalidJsonAcpPart = {
            type: 'dynamic-tool',
            toolCallId: 'acp-3',
            toolName: 'acp.acp_provider_agent_dynamic_tool',
            title: 'Reading src/partial.ts',
            state: 'input-streaming',
            input: '{"toolName":"Reading',
        } as unknown as UIMessage['parts'][number];
        const normalizedInvalid = normalizeToolPart(invalidJsonAcpPart as Parameters<typeof normalizeToolPart>[0], 3);
        expect(normalizedInvalid.displayName).toBe('Reading src/partial.ts');
        expect(normalizedInvalid.category).toBe('read');
        expect(normalizedInvalid.filePaths).toEqual(['src/partial.ts']);

        const customToolTypePart = {
            type: 'custom-tool',
            toolCallId: 'custom-1',
            state: 'output-available',
            input: null,
        } as unknown as UIMessage['parts'][number];
        const normalizedCustom = normalizeToolPart(customToolTypePart as Parameters<typeof normalizeToolPart>[0], 4);
        expect(normalizedCustom.rawToolName).toBe('custom-tool');
        expect(normalizedCustom.displayName).toBe('custom-tool');
    });

    it('classifies commands, edits, reads, and general tools accurately', () => {
        expect(classifyToolExecution('bash', 'bash', { command: 'ls' })).toBe('command');
        expect(classifyToolExecution('run_shell_command', 'run_shell_command', {})).toBe('command');
        expect(classifyToolExecution('Run git status', 'acp.acp_provider_agent_dynamic_tool', {})).toBe('command');
        expect(classifyToolExecution('Running pnpm lint', 'acp.acp_provider_agent_dynamic_tool', {})).toBe('command');
        expect(classifyToolExecution('customRunner', 'customRunner', { cmd: 'echo hi' })).toBe('command');
        expect(classifyToolExecution('run_workflow', 'run_workflow', {})).toBe('tool');

        expect(classifyToolExecution('edit_file', 'edit_file', { path: 'a.ts' })).toBe('edit');
        expect(classifyToolExecution('replace_file_content', 'replace_file_content', { TargetFile: 'b.ts' })).toBe(
            'edit',
        );
        expect(classifyToolExecution('Write README.md', 'acp.acp_provider_agent_dynamic_tool', {})).toBe('edit');
        expect(classifyToolExecution('Editing src/a.ts', 'acp.acp_provider_agent_dynamic_tool', {})).toBe('edit');
        expect(classifyToolExecution('str_replace_editor', 'str_replace_editor', { command: 'str_replace' })).toBe(
            'edit',
        );

        expect(classifyToolExecution('readFile', 'readFile', { path: 'a.ts' })).toBe('read');
        expect(classifyToolExecution('mcp__fs__read_text_file', 'mcp__fs__read_text_file', {})).toBe('read');
        expect(classifyToolExecution('fs:read_file', 'fs:read_file', {})).toBe('read');
        expect(classifyToolExecution('str_replace_editor', 'str_replace_editor', { command: 'view' })).toBe('read');
        expect(classifyToolExecution('Read(src/index.ts)', 'acp.acp_provider_agent_dynamic_tool', {})).toBe('read');
        expect(classifyToolExecution('Read file src/index.ts', 'acp.acp_provider_agent_dynamic_tool', {})).toBe('read');

        expect(classifyToolExecution('search_files', 'search_files', {})).toBe('tool');
        expect(classifyToolExecution('list_directory', 'list_directory', {})).toBe('tool');
        expect(classifyToolExecution('webSearch', 'webSearch', { query: 'test' })).toBe('tool');
    });

    it('extracts file paths from single, multi-path, and title inputs', () => {
        expect(extractFilePaths('read', 'readFile', { file_path: 'src/a.ts' })).toEqual(['src/a.ts']);
        expect(
            extractFilePaths('read', 'read_multiple_files', {
                paths: ['a.ts', { path: 'b.ts' }, 42, { other: 'ignored' }],
                files: 'not-an-array',
            }),
        ).toEqual(['a.ts', 'b.ts']);
        expect(extractFilePaths('edit', 'Edit "src/c.ts"', {})).toEqual(['src/c.ts']);
        expect(extractFilePaths('read', "Read 'src/d.ts'", {})).toEqual(['src/d.ts']);
        expect(extractFilePaths('read', 'Read `src/e.ts`', {})).toEqual(['src/e.ts']);
        expect(extractFilePaths('read', 'Read file src/f.ts', {})).toEqual(['src/f.ts']);
        expect(extractFilePaths('read', 'Read file', {})).toEqual([]);
        expect(extractFilePaths('command', 'bash', { path: '/tmp' })).toEqual([]);
    });

    it('formats summary counts as Ran X commands, edited Y files, read Z files', () => {
        const parts: UIMessage['parts'] = [];
        for (let i = 0; i < 5; i += 1) {
            parts.push({
                type: 'dynamic-tool',
                toolCallId: `cmd-${i}`,
                toolName: 'run_command',
                state: 'output-available',
                input: { command: `echo ${i}` },
                output: 'ok',
            });
        }
        for (let i = 0; i < 3; i += 1) {
            parts.push({
                type: 'dynamic-tool',
                toolCallId: `edit-${i}`,
                toolName: 'edit_file',
                state: 'output-available',
                input: { path: `src/edit-${i}.ts` },
                output: 'ok',
            });
        }
        for (let i = 0; i < 8; i += 1) {
            parts.push({
                type: 'dynamic-tool',
                toolCallId: `read-${i}`,
                toolName: 'read_file',
                state: 'output-available',
                input: { path: `src/read-${i}.ts` },
                output: 'ok',
            });
        }
        // Duplicate read on the same file should not inflate unique read file count.
        parts.push({
            type: 'dynamic-tool',
            toolCallId: 'read-dup',
            toolName: 'read_file',
            state: 'output-available',
            input: { path: 'src/read-0.ts' },
            output: 'ok',
        });

        const segments = groupMessageParts(parts);
        expect(segments).toHaveLength(1);
        expect(segments[0].kind).toBe('tool-group');
        if (segments[0].kind === 'tool-group') {
            expect(segments[0].summary.text).toBe('Ran 5 commands, edited 3 files, read 8 files');
            expect(segments[0].summary.isFinished).toBe(true);
            expect(segments[0].summary.isRunning).toBe(false);
            expect(segments[0].summary.primaryCategory).toBe('tool');
        }
    });

    it('handles singular counts, mixed general tools, fallback keys, and running/approval/error states', () => {
        const items = [
            normalizeToolPart(
                {
                    type: 'dynamic-tool',
                    toolCallId: 'e1',
                    toolName: 'edit_file',
                    state: 'output-error',
                    input: {},
                    errorText: 'boom',
                },
                0,
            ),
            normalizeToolPart(
                {
                    type: 'dynamic-tool',
                    toolCallId: 'r1',
                    toolName: 'read_file',
                    state: 'output-denied',
                    input: {},
                    approval: { id: 'app-denied', approved: false },
                },
                1,
            ),
            normalizeToolPart(
                {
                    type: 'dynamic-tool',
                    toolCallId: 't1',
                    toolName: 'webSearch',
                    state: 'approval-requested',
                    input: { query: 'cosmo' },
                    approval: { id: 'app-1' },
                },
                2,
            ),
        ];

        const summary = summarizeToolGroup(items);
        expect(summary.text).toBe('Edited 1 file, read 1 file, used 1 tool');
        expect(summary.isFinished).toBe(false);
        expect(summary.hasPendingApproval).toBe(true);
        expect(summary.hasError).toBe(true);
        expect(summary.lineStatus).toBe('error');

        const unknownStateSummary = summarizeToolGroup([
            normalizeToolPart(
                {
                    type: 'dynamic-tool',
                    toolCallId: 'u1',
                    toolName: 'edit_file',
                    state: 'custom-pending-state' as unknown as 'input-available',
                    input: { path: 'x.ts' },
                },
                0,
            ),
        ]);
        expect(unknownStateSummary.isFinished).toBe(false);
        expect(unknownStateSummary.primaryCategory).toBe('edit');
    });

    it('groups consecutive tool parts across step-start and empty text while splitting around content and files', () => {
        const parts: UIMessage['parts'] = [
            { type: 'step-start' },
            {
                type: 'dynamic-tool',
                toolCallId: 'c1',
                toolName: 'bash',
                state: 'output-available',
                input: { command: 'pwd' },
                output: '/',
            },
            { type: 'step-start' },
            { type: 'text', text: '' },
            {
                type: 'dynamic-tool',
                toolCallId: 'r1',
                toolName: 'readFile',
                state: 'output-available',
                input: { path: 'a.ts' },
                output: 'a',
            },
            { type: 'text', text: 'Middle summary' },
            {
                type: 'dynamic-tool',
                toolCallId: 'e1',
                toolName: 'editFile',
                state: 'input-available',
                input: { path: 'b.ts' },
            },
            {
                type: 'file',
                mediaType: 'image/png',
                url: 'https://example.com/a.png',
                filename: 'a.png',
            },
            {
                type: 'dynamic-tool',
                toolCallId: 't2',
                toolName: 'webSearch',
                state: 'approval-responded',
                input: { query: 'test' },
                approval: { id: 'app-2', approved: true },
            },
        ];

        const segments = groupMessageParts(parts);
        expect(segments).toHaveLength(5);
        expect(segments[0].kind).toBe('tool-group');
        expect(segments[1].kind).toBe('text');
        expect(segments[2].kind).toBe('tool-group');
        expect(segments[3].kind).toBe('file');
        expect(segments[4].kind).toBe('tool-group');
        if (
            segments[0].kind === 'tool-group' &&
            segments[1].kind === 'text' &&
            segments[2].kind === 'tool-group' &&
            segments[3].kind === 'file' &&
            segments[4].kind === 'tool-group'
        ) {
            expect(segments[0].summary.text).toBe('Ran 1 command, read 1 file');
            expect(segments[1].partIndex).toBe(5);
            expect(segments[2].summary.text).toBe('Edited 1 file');
            expect(segments[2].summary.lineStatus).toBe('running');
            expect(segments[2].summary.primaryCategory).toBe('edit');
            expect(segments[3].partIndex).toBe(7);
            expect(segments[4].summary.text).toBe('Used 1 tool');
            expect(segments[4].summary.lineStatus).toBe('running');
            expect(segments[4].summary.primaryCategory).toBe('tool');
        }
    });
});
