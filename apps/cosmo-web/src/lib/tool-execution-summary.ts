import type { DynamicToolUIPart, ToolUIPart, UIMessage, UITools } from 'ai';

export type AnyToolUIPart = DynamicToolUIPart | ToolUIPart<UITools>;

export type ToolExecutionCategory = 'command' | 'edit' | 'read' | 'tool';

export interface NormalizedToolPart {
    part: AnyToolUIPart;
    partIndex: number;
    rawToolName: string;
    displayName: string;
    toolInput: unknown;
    category: ToolExecutionCategory;
    filePaths: string[];
}

export interface ToolGroupSummary {
    text: string;
    commandCount: number;
    editCount: number;
    readCount: number;
    otherToolCount: number;
    isRunning: boolean;
    hasPendingApproval: boolean;
    isFinished: boolean;
    hasError: boolean;
    lineStatus: 'running' | 'error' | undefined;
    primaryCategory: ToolExecutionCategory;
}

export type MessageRenderSegment =
    | {
          kind: 'text';
          part: Extract<UIMessage['parts'][number], { type: 'text' }>;
          partIndex: number;
      }
    | {
          kind: 'file';
          part: Extract<UIMessage['parts'][number], { type: 'file' }>;
          partIndex: number;
      }
    | {
          kind: 'tool-group';
          id: string;
          items: NormalizedToolPart[];
          summary: ToolGroupSummary;
      };

const ACP_DYNAMIC_TOOL_NAME = 'acp.acp_provider_agent_dynamic_tool';

const EDITOR_SUBCOMMAND_TOOLS = new Set(['str replace editor', 'str replace based edit tool', 'text editor']);

const NON_FILE_OP_TOOLS = new Set([
    'search files',
    'find files',
    'find by name',
    'list files',
    'list dir',
    'list directory',
    'ls',
    'glob',
    'grep',
    'grep search',
    'search file content',
    'get file info',
    'web search',
    'web fetch',
    'fetch',
    'google web search',
]);

const COMMAND_TOOL_NAMES = new Set([
    'bash',
    'sh',
    'zsh',
    'fish',
    'cmd',
    'powershell',
    'pwsh',
    'shell',
    'terminal',
    'exec',
    'execute',
    'command',
    'run command',
    'execute command',
    'exec command',
    'run shell',
    'run shell command',
    'shell exec',
    'shell execute',
    'local shell',
    'run terminal',
    'run in terminal',
    'execute in terminal',
    'create terminal',
    'run',
]);

const EDIT_TOOL_NAMES = new Set([
    'edit',
    'edit file',
    'edit files',
    'multi edit',
    'multiedit',
    'write',
    'write file',
    'write text file',
    'write to file',
    'create file',
    'create new file',
    'new file',
    'replace',
    'replace file content',
    'multi replace file content',
    'replace in file',
    'patch',
    'apply patch',
    'patch file',
    'update file',
    'modify file',
    'save file',
    'delete file',
    'remove file',
    'unlink file',
    'move file',
    'rename file',
    'notebook edit',
    'notebookedit',
    'str replace',
    'append file',
    'prepend file',
]);

const READ_TOOL_NAMES = new Set([
    'read',
    'read file',
    'read files',
    'read text file',
    'read media file',
    'read multiple files',
    'read many files',
    'view',
    'view file',
    'view file outline',
    'view code item',
    'open file',
    'get file',
    'cat',
    'notebook read',
    'notebookread',
]);

const COMMAND_TITLE_REGEX = /^(?:bash|sh|zsh|fish|shell|terminal|exec|execute|executing|command)\b(?:\s|[:(]|$)/i;
const RUN_TITLE_REGEX = /^(?:run|ran|running)\s+(?!workflow\b|task\b)/i;
const EDIT_TITLE_REGEX =
    /^(?:edit|edited|editing|write|wrote|writing|writefile|create|created|creating|replace|replaced|replacing|patch|patched|patching|update|updated|updating|modify|modified|modifying|save|saved|saving|delete|deleted|deleting|remove|removed|removing|move|moved|moving|rename|renamed|renaming|multiedit|multi-edit|apply_patch)\b(?:\s|[:(]|$)/i;
const READ_TITLE_REGEX = /^(?:read|reading|readfile|view|viewed|viewing|open|opened|opening|cat)\b(?:\s|[:(]|$)/i;

const SINGLE_PATH_KEYS = [
    'path',
    'file_path',
    'filePath',
    'filepath',
    'target_file',
    'targetFile',
    'filename',
    'file',
    'absolutePath',
    'AbsolutePath',
    'targetPath',
    'TargetFile',
    'uri',
    'destination',
    'dest',
] as const;

const MULTI_PATH_KEYS = ['paths', 'files', 'file_paths', 'filePaths'] as const;

const PAREN_PATH_REGEX = /^[a-zA-Z_]+\(([^)]+)\)$/;
const TITLE_PATH_REGEX =
    /^(?:read|reading|readfile|view|viewed|viewing|open|opened|opening|cat|edit|edited|editing|write|wrote|writing|writefile|create|created|creating|replace|replaced|replacing|patch|patched|patching|update|updated|updating|modify|modified|modifying|save|saved|saving|delete|deleted|deleting|remove|removed|removing|move|moved|moving|rename|renamed|renaming)[:\s]+(.+)$/i;

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Identify whether a message part represents a static or dynamic tool invocation.
export function isToolPart(part: UIMessage['parts'][number]): part is AnyToolUIPart {
    return part.type === 'dynamic-tool' || part.type.startsWith('tool-') || part.type.endsWith('-tool');
}

// Strip MCP server/namespace prefixes and normalize camelCase/snake_case identifiers into lowercase words.
function normalizeToolIdentifier(name: string): string {
    let base = name.trim();
    if (!/\s/.test(base)) {
        if (base.includes('__')) {
            base = base.split('__').pop() ?? base;
        } else if (base.includes('/')) {
            base = base.split('/').pop() ?? base;
        } else if (base.includes('.')) {
            base = base.split('.').pop() ?? base;
        } else if (base.includes(':')) {
            base = base.split(':').pop() ?? base;
        }
    }

    return base
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .replace(/[_-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

// Extract the raw tool name from either a dynamic-tool or static tool-* UI part.
function getRawToolName(part: AnyToolUIPart): string {
    if ('toolName' in part && typeof part.toolName === 'string' && part.toolName.length > 0) {
        return part.toolName;
    }
    if (part.type.startsWith('tool-')) {
        return part.type.slice(5);
    }
    return part.type;
}

// Unwrap ACP's dynamic tool envelope so callers work with the actual tool title and arguments.
function unwrapToolPart(part: AnyToolUIPart): {
    rawToolName: string;
    displayName: string;
    toolInput: unknown;
} {
    const rawToolName = getRawToolName(part);
    const partInput = 'input' in part ? part.input : undefined;
    const partTitle = 'title' in part && typeof part.title === 'string' ? part.title.trim() : '';

    if (rawToolName === ACP_DYNAMIC_TOOL_NAME) {
        let parsedInput: unknown = partInput;
        if (typeof partInput === 'string') {
            try {
                parsedInput = JSON.parse(partInput);
            } catch {
                parsedInput = partInput;
            }
        }

        if (isPlainObject(parsedInput)) {
            const innerName = typeof parsedInput.toolName === 'string' ? parsedInput.toolName.trim() : '';
            const innerArgs = 'args' in parsedInput ? parsedInput.args : parsedInput;
            return {
                rawToolName: rawToolName,
                displayName: innerName || partTitle || rawToolName,
                toolInput: innerArgs,
            };
        }
    }

    return {
        rawToolName: rawToolName,
        displayName: partTitle || rawToolName,
        toolInput: partInput,
    };
}

// Classify a tool call into command execution, file edit, file read, or general tool usage.
export function classifyToolExecution(
    displayName: string,
    rawToolName: string,
    toolInput: unknown,
): ToolExecutionCategory {
    const normalizedDisplay = normalizeToolIdentifier(displayName);
    const normalizedRaw = normalizeToolIdentifier(rawToolName);

    if (EDITOR_SUBCOMMAND_TOOLS.has(normalizedDisplay) || EDITOR_SUBCOMMAND_TOOLS.has(normalizedRaw)) {
        if (isPlainObject(toolInput) && toolInput.command === 'view') {
            return 'read';
        }
        return 'edit';
    }

    if (NON_FILE_OP_TOOLS.has(normalizedDisplay) || NON_FILE_OP_TOOLS.has(normalizedRaw)) {
        return 'tool';
    }

    const trimmedTitle = displayName.trim();
    if (
        COMMAND_TOOL_NAMES.has(normalizedDisplay) ||
        COMMAND_TOOL_NAMES.has(normalizedRaw) ||
        COMMAND_TITLE_REGEX.test(trimmedTitle) ||
        RUN_TITLE_REGEX.test(trimmedTitle)
    ) {
        return 'command';
    }

    if (
        EDIT_TOOL_NAMES.has(normalizedDisplay) ||
        EDIT_TOOL_NAMES.has(normalizedRaw) ||
        EDIT_TITLE_REGEX.test(trimmedTitle)
    ) {
        return 'edit';
    }

    if (
        READ_TOOL_NAMES.has(normalizedDisplay) ||
        READ_TOOL_NAMES.has(normalizedRaw) ||
        READ_TITLE_REGEX.test(trimmedTitle)
    ) {
        return 'read';
    }

    if (
        isPlainObject(toolInput) &&
        ((typeof toolInput.command === 'string' && toolInput.command.trim().length > 0) ||
            (typeof toolInput.cmd === 'string' && toolInput.cmd.trim().length > 0))
    ) {
        return 'command';
    }

    return 'tool';
}

function unquoteToken(token: string): string {
    const trimmed = token.trim();
    if (
        (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
        (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
        (trimmed.startsWith('`') && trimmed.endsWith('`'))
    ) {
        return trimmed.slice(1, -1).trim();
    }
    return trimmed;
}

// Extract target file path(s) from tool input or ACP title so multi-step reads/edits on one file count once.
export function extractFilePaths(category: ToolExecutionCategory, displayName: string, toolInput: unknown): string[] {
    if (category !== 'read' && category !== 'edit') {
        return [];
    }

    const paths = new Set<string>();

    if (isPlainObject(toolInput)) {
        for (const key of SINGLE_PATH_KEYS) {
            const value = toolInput[key];
            if (typeof value === 'string' && value.trim().length > 0) {
                paths.add(value.trim());
            }
        }
        for (const key of MULTI_PATH_KEYS) {
            const value = toolInput[key];
            if (!Array.isArray(value)) continue;
            for (const item of value) {
                if (typeof item === 'string' && item.trim().length > 0) {
                    paths.add(item.trim());
                } else if (isPlainObject(item)) {
                    for (const pathKey of SINGLE_PATH_KEYS) {
                        const nested = item[pathKey];
                        if (typeof nested === 'string' && nested.trim().length > 0) {
                            paths.add(nested.trim());
                            break;
                        }
                    }
                }
            }
        }
    }

    if (paths.size > 0) {
        return Array.from(paths);
    }

    const trimmed = displayName.trim();
    const parenMatch = trimmed.match(PAREN_PATH_REGEX);
    const titleMatch = parenMatch ? null : trimmed.match(TITLE_PATH_REGEX);
    const rawCandidate = parenMatch?.[1] ?? titleMatch?.[1];
    if (rawCandidate) {
        const tokens = rawCandidate.split(/\s+/);
        for (const rawToken of tokens) {
            const candidate = unquoteToken(rawToken);
            const lower = candidate.toLowerCase();
            if (lower === 'file' || lower === 'files') {
                continue;
            }
            if (
                candidate.length > 0 &&
                (candidate.includes('/') || candidate.includes('\\') || candidate.includes('.'))
            ) {
                paths.add(candidate);
            }
            break;
        }
    }

    return Array.from(paths);
}

// Normalize a single tool part into display, category, and path metadata.
export function normalizeToolPart(part: AnyToolUIPart, partIndex: number): NormalizedToolPart {
    const { rawToolName, displayName, toolInput } = unwrapToolPart(part);
    const category = classifyToolExecution(displayName, rawToolName, toolInput);
    const filePaths = extractFilePaths(category, displayName, toolInput);

    return {
        part: part,
        partIndex: partIndex,
        rawToolName: rawToolName,
        displayName: displayName,
        toolInput: toolInput,
        category: category,
        filePaths: filePaths,
    };
}

function formatSummarySegment(
    verb: string,
    count: number,
    singular: string,
    plural: string,
    capitalize: boolean,
): string {
    const label = count === 1 ? singular : plural;
    const prefix = capitalize ? verb.charAt(0).toUpperCase() + verb.slice(1) : verb;
    return `${prefix} ${count} ${label}`;
}

// Aggregate counts and execution state across a contiguous run of tool calls.
export function summarizeToolGroup(items: NormalizedToolPart[]): ToolGroupSummary {
    let commandCount = 0;
    const editedFiles = new Set<string>();
    const readFiles = new Set<string>();
    let otherToolCount = 0;

    let isRunning = false;
    let hasPendingApproval = false;
    let isFinished = true;
    let hasError = false;

    for (const item of items) {
        switch (item.category) {
            case 'command':
                commandCount += 1;
                break;
            case 'edit':
                if (item.filePaths.length > 0) {
                    for (const filePath of item.filePaths) {
                        editedFiles.add(filePath);
                    }
                } else {
                    editedFiles.add(`__call_${item.part.toolCallId || item.partIndex}`);
                }
                break;
            case 'read':
                if (item.filePaths.length > 0) {
                    for (const filePath of item.filePaths) {
                        readFiles.add(filePath);
                    }
                } else {
                    readFiles.add(`__call_${item.part.toolCallId || item.partIndex}`);
                }
                break;
            case 'tool':
                otherToolCount += 1;
                break;
        }

        const state = item.part.state ?? 'input-available';
        if (state === 'output-error') {
            hasError = true;
        }
        if (state === 'approval-requested') {
            hasPendingApproval = true;
            isFinished = false;
        } else if (state === 'input-streaming' || state === 'input-available' || state === 'approval-responded') {
            isRunning = true;
            isFinished = false;
        } else if (state !== 'output-available' && state !== 'output-error' && state !== 'output-denied') {
            isFinished = false;
        }
    }

    const editCount = editedFiles.size;
    const readCount = readFiles.size;

    const segments: string[] = [];
    if (commandCount > 0) {
        segments.push(formatSummarySegment('ran', commandCount, 'command', 'commands', segments.length === 0));
    }
    if (editCount > 0) {
        segments.push(formatSummarySegment('edited', editCount, 'file', 'files', segments.length === 0));
    }
    if (readCount > 0) {
        segments.push(formatSummarySegment('read', readCount, 'file', 'files', segments.length === 0));
    }
    if (otherToolCount > 0) {
        segments.push(formatSummarySegment('used', otherToolCount, 'tool', 'tools', segments.length === 0));
    }

    const nonZeroCategories: ToolExecutionCategory[] = [];
    if (commandCount > 0) nonZeroCategories.push('command');
    if (editCount > 0) nonZeroCategories.push('edit');
    if (readCount > 0) nonZeroCategories.push('read');
    if (otherToolCount > 0) nonZeroCategories.push('tool');

    const primaryCategory: ToolExecutionCategory = nonZeroCategories.length === 1 ? nonZeroCategories[0] : 'tool';

    const lineStatus: 'running' | 'error' | undefined =
        isRunning && !hasPendingApproval ? 'running' : hasError ? 'error' : undefined;

    return {
        text: segments.join(', '),
        commandCount: commandCount,
        editCount: editCount,
        readCount: readCount,
        otherToolCount: otherToolCount,
        isRunning: isRunning,
        hasPendingApproval: hasPendingApproval,
        isFinished: isFinished,
        hasError: hasError,
        lineStatus: lineStatus,
        primaryCategory: primaryCategory,
    };
}

// Group consecutive tool executions into summary blocks while preserving text and file part ordering.
export function groupMessageParts(parts: UIMessage['parts']): MessageRenderSegment[] {
    const segments: MessageRenderSegment[] = [];
    let pendingTools: NormalizedToolPart[] = [];

    const flushTools = () => {
        if (pendingTools.length === 0) return;
        segments.push({
            kind: 'tool-group',
            id: `tool-group-${pendingTools[0].partIndex}`,
            items: pendingTools,
            summary: summarizeToolGroup(pendingTools),
        });
        pendingTools = [];
    };

    for (let i = 0; i < parts.length; i += 1) {
        const part = parts[i];
        if (part.type === 'text') {
            if (part.text.length > 0) {
                flushTools();
                segments.push({ kind: 'text', part: part, partIndex: i });
            }
            continue;
        }
        if (part.type === 'file') {
            flushTools();
            segments.push({ kind: 'file', part: part, partIndex: i });
            continue;
        }
        if (isToolPart(part)) {
            pendingTools.push(normalizeToolPart(part, i));
        }
    }

    flushTools();
    return segments;
}
