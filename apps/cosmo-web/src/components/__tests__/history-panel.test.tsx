import { HistoryPanel } from '@/components/history-panel';
import { HistoryPreviewItem } from '@/components/history-preview-item';
import { fireEvent, render, screen } from '@testing-library/react';
import { Plus } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';

// Keep the test data minimal so the shared panel contract is easy to verify.
function buildHistoryPanel() {
    const onCreate = vi.fn();
    const onSearch = vi.fn();
    const onSelect = vi.fn();

    render(
        <HistoryPanel
            action={{
                ariaLabel: 'Create item',
                icon: Plus,
                label: 'Create item',
                onClick: onCreate,
            }}
            getItemKey={(item) => {
                return item.id;
            }}
            items={[{ id: 'item-1', label: 'First item' }]}
            onSearch={onSearch}
            renderPreview={(item) => {
                return {
                    onSelect: () => {
                        return onSelect(item.id);
                    },
                    selected: false,
                    summary: <p>Summary</p>,
                    title: <span>{item.label}</span>,
                };
            }}
            searchAriaLabel="Search items"
            searchPlaceholder="Search items..."
            title="Items"
        />,
    );

    return { onCreate: onCreate, onSearch: onSearch, onSelect: onSelect };
}

describe('HistoryPanel', () => {
    it('renders the shared chrome and forwards search and action events', () => {
        const { onCreate, onSearch } = buildHistoryPanel();

        expect(screen.getByRole('heading', { name: 'Items' })).toBeInTheDocument();
        expect(screen.getByText('First item')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /create item/i }));
        fireEvent.change(screen.getByRole('textbox', { name: /search items/i }), {
            target: { value: 'first' },
        });

        expect(onCreate).toHaveBeenCalledTimes(1);
        expect(onSearch).toHaveBeenCalledWith('first');
    });

    it('supports keyboard selection through the shared history row primitive', () => {
        const { onSelect } = buildHistoryPanel();
        const item = screen.getByRole('button', { name: /first item/i });

        fireEvent.keyDown(item, { key: 'Enter' });
        fireEvent.keyDown(item, { key: ' ' });

        expect(onSelect).toHaveBeenCalledTimes(2);
        expect(onSelect).toHaveBeenNthCalledWith(1, 'item-1');
        expect(onSelect).toHaveBeenNthCalledWith(2, 'item-1');
    });

    it('renders the shared preview layout with header and footer trailing content', () => {
        const onSelect = vi.fn();

        render(
            <HistoryPreviewItem
                footerTrailing={<span>pinned</span>}
                headerTrailing="10:30 AM"
                onSelect={onSelect}
                summary={<p>Summary text</p>}
                title={<h3>Preview title</h3>}
            />,
        );

        expect(screen.getByRole('button', { name: /preview title/i })).toBeInTheDocument();
        expect(screen.getByText('10:30 AM')).toBeInTheDocument();
        expect(screen.getByText('Summary text')).toBeInTheDocument();
        expect(screen.getByText('pinned')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /preview title/i }));

        expect(onSelect).toHaveBeenCalledTimes(1);
    });

    it('orders groups independently of input order and preserves order within each group', () => {
        render(
            <HistoryPanel
                action={{ ariaLabel: 'Create item', icon: Plus, label: 'Create item', onClick: vi.fn() }}
                getItemGroup={(item) => {
                    return item.group;
                }}
                groupOrder={['Pinned', 'Today', 'Yesterday', 'Earlier']}
                getItemKey={(item) => {
                    return item.label;
                }}
                items={[
                    { group: 'Yesterday', label: 'Yesterday item' },
                    { group: 'Pinned', label: 'Pinned yesterday' },
                    { group: 'Earlier', label: 'Old item' },
                    { group: 'Today', label: 'Today first' },
                    { group: 'Today', label: 'Today second' },
                ]}
                onSearch={vi.fn()}
                renderPreview={(item) => {
                    return { onSelect: vi.fn(), summary: '', title: item.label };
                }}
                searchAriaLabel="Search items"
                searchPlaceholder="Search items..."
                title="Items"
            />,
        );
        expect(
            screen
                .getAllByRole('button')
                .slice(1)
                .map((button) => {
                    return button.textContent;
                }),
        ).toEqual(['Pinned yesterday', 'Today first', 'Today second', 'Yesterday item', 'Old item']);
    });

    it('deduplicates items with duplicate keys', () => {
        render(
            <HistoryPanel
                action={{
                    ariaLabel: 'Create item',
                    icon: Plus,
                    label: 'Create item',
                    onClick: vi.fn(),
                }}
                getItemGroup={() => {
                    return 'Today';
                }}
                getItemKey={(item) => {
                    return item.id;
                }}
                items={[
                    { id: 'dup-1', label: 'Item A' },
                    { id: 'dup-1', label: 'Item A duplicate' },
                ]}
                onSearch={vi.fn()}
                renderPreview={(item) => {
                    return {
                        onSelect: vi.fn(),
                        selected: false,
                        summary: <p>Summary</p>,
                        title: <span>{item.label}</span>,
                    };
                }}
                searchAriaLabel="Search items"
                searchPlaceholder="Search items..."
                title="Items"
            />,
        );

        expect(screen.getByText('Item A')).toBeInTheDocument();
        expect(screen.queryByText('Item A duplicate')).not.toBeInTheDocument();
    });
});
