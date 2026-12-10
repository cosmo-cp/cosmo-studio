import { useOpenLocalFile } from '@/features/chat/local-file-api';
import { FilePreviewContext, FilePreviewMessageContext } from '@/features/chat/use-file-preview';
import { cjk } from '@streamdown/cjk';
import { code } from '@streamdown/code';
import { math } from '@streamdown/math';
import { mermaid } from '@streamdown/mermaid';
import { type ComponentProps, type ReactNode, useContext } from 'react';
import { type AllowElement, defaultRehypePlugins, type ExtraProps, Streamdown } from 'streamdown';

type MarkdownNode = NonNullable<Parameters<AllowElement>[2]>['children'][number];
type MarkdownParent = { children: MarkdownNode[] };
type MarkdownElement = NonNullable<ExtraProps['node']>;
const fileReferencePrefix = 'cosmo-local-file:';
const fileProtocol = /^file:\/\//i;

// Use the decoded filename for references that only supply a URL.
function fileName(url: string): string {
    let basename = 'Local file';
    try {
        basename = new URL(url).pathname.split('/').filter(Boolean).at(-1) || basename;
        return decodeURIComponent(basename);
    } catch {
        return basename;
    }
}

// Preserve the destination for the desktop action without emitting a file navigation target.
function fileReference(url: string, children: MarkdownElement['children']): MarkdownElement {
    return {
        type: 'element',
        tagName: 'span',
        properties: { title: `${fileReferencePrefix}${url}` },
        children: children,
    };
}

// Replace parenthesized URLs in prose, reusing a preceding filename when one is already present.
function appendProseFileReferences(value: string, children: MarkdownParent['children']) {
    const references = /\((file:\/\/(?:[^\s<>()]|\([^\s<>()]*\))+)\)/gi;
    let offset = 0;
    for (const match of value.matchAll(references)) {
        const [reference, url] = match;
        const name = fileName(url);
        const before = value.slice(offset, match.index);
        const trimmed = before.trimEnd();
        const labelStart = trimmed.length - name.length;
        const hasLabel =
            trimmed.endsWith(name) && (labelStart === 0 || /[^\p{L}\p{N}_.-]/u.test(trimmed[labelStart - 1]));
        const previous = children.at(-1);
        const codeLabel =
            !trimmed &&
            previous?.type === 'element' &&
            previous.tagName === 'code' &&
            previous.children.length === 1 &&
            previous.children[0].type === 'text' &&
            previous.children[0].value === name;
        if (codeLabel) children.pop();
        const prefix = hasLabel ? trimmed.slice(0, labelStart) : codeLabel ? '' : `${before}(`;
        if (prefix) children.push({ type: 'text', value: prefix });
        children.push(fileReference(url, [{ type: 'text', value: name }]));
        if (!hasLabel && !codeLabel) children.push({ type: 'text', value: ')' });
        offset = match.index + reference.length;
    }
    if (offset < value.length) children.push({ type: 'text', value: value.slice(offset) });
}

// Convert file references before sanitization while leaving literal code and regular links alone.
function displayFileReferences(parent: MarkdownParent) {
    const children: MarkdownParent['children'] = [];
    for (const node of parent.children) {
        if (node.type === 'text' && /\(file:\/\//i.test(node.value)) {
            appendProseFileReferences(node.value, children);
            continue;
        }

        if (node.type === 'element') {
            if (node.tagName === 'a') {
                const { href } = node.properties;
                if (typeof href === 'string' && fileProtocol.test(href)) {
                    const [label] = node.children;
                    const useFileName =
                        !label ||
                        (node.children.length === 1 && label.type === 'text' && fileProtocol.test(label.value));
                    children.push(
                        fileReference(href, useFileName ? [{ type: 'text', value: fileName(href) }] : node.children),
                    );
                    continue;
                }
            } else if (node.tagName !== 'code' && node.tagName !== 'pre') {
                displayFileReferences(node);
            }
        }
        children.push(node);
    }
    parent.children = children;
}

const { raw, sanitize, harden } = defaultRehypePlugins;
const rehypePlugins = [
    raw,
    () => {
        return displayFileReferences;
    },
    sanitize,
    harden,
];
const plugins = { cjk: cjk, code: code, math: math, mermaid: mermaid };

// Give desktop references a keyboard-accessible action and keep browser references readable.
export function LocalFileReference({ url, children }: { url: string; children: ReactNode }) {
    const preview = useContext(FilePreviewContext);
    const messageId = useContext(FilePreviewMessageContext);
    const { canOpen, open, isLoading } = useOpenLocalFile();

    if (!preview && !canOpen) return <span>{children}</span>;

    return (
        <button
            type="button"
            className="wrap-anywhere rounded-sm text-left font-medium text-blue-700 underline focus-visible:ring-2 focus-visible:ring-ring dark:text-blue-300 [&_code]:text-inherit"
            disabled={isLoading}
            onClick={(event) => {
                if (preview) {
                    preview(url, event.currentTarget, messageId);
                    return;
                }
                void open(url);
            }}
        >
            {children}
        </button>
    );
}

// Render local references from text metadata so the Markdown parser never emits a file URL as a navigation target.
function MarkdownSpan({ node: _node, title, children, ...props }: ComponentProps<'span'> & ExtraProps) {
    if (title?.startsWith(fileReferencePrefix)) {
        return <LocalFileReference url={title.slice(fileReferencePrefix.length)}>{children}</LocalFileReference>;
    }
    return (
        <span title={title} {...props}>
            {children}
        </span>
    );
}

const components = { span: MarkdownSpan };

// Share the same Markdown rendering rules across chat messages and reasoning traces.
export function ChatMarkdown({ children, className }: { children: string; className?: string }) {
    return (
        <Streamdown className={className} components={components} plugins={plugins} rehypePlugins={rehypePlugins}>
            {children}
        </Streamdown>
    );
}
