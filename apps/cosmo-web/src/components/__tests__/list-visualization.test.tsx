import { ListVisualization } from '@/components/list-visualization';
import { TableCell } from '@/components/ui/table';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

describe('ListVisualization', () => {
    it('filters rows, groups them, and passes the visible group to its action', () => {
        const onDelete = vi.fn();
        const items = [
            { id: '1', name: 'Alpha', group: 'One' },
            { id: '2', name: 'Beta', group: 'One' },
            { id: '3', name: 'Gamma', group: 'Two' },
        ];
        render(
            <ListVisualization
                items={items}
                getKey={(item) => {
                    return item.id;
                }}
                getSearchText={(item) => {
                    return item.name;
                }}
                groups={[
                    {
                        value: 'group',
                        label: 'Category',
                        getGroup: (item) => {
                            return { key: item.group, label: item.group };
                        },
                    },
                ]}
                columns={[{ label: 'Name' }]}
                renderRow={(item) => {
                    return <TableCell>{item.name}</TableCell>;
                }}
                renderGroupActions={(group) => {
                    return (
                        <button
                            type="button"
                            onClick={() => {
                                return onDelete(group);
                            }}
                        >
                            Delete {group.label}
                        </button>
                    );
                }}
                searchLabel="Search items"
                emptyMessage="No items"
                noResultsMessage="No matches"
            />,
        );
        expect(screen.queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument();
        fireEvent.change(screen.getByLabelText('Group by'), { target: { value: 'group' } });
        expect(within(screen.getByRole('region', { name: 'One' })).getByText('Beta')).toBeInTheDocument();
        fireEvent.change(screen.getByLabelText('Search items'), { target: { value: 'alpha' } });
        fireEvent.click(screen.getByRole('button', { name: 'Delete One' }));
        expect(onDelete).toHaveBeenCalledWith({ key: 'One', label: 'One', groupBy: 'group', items: [items[0]] });
        fireEvent.change(screen.getByLabelText('Search items'), { target: { value: 'missing' } });
        expect(screen.getByText('No matches')).toBeInTheDocument();
    });
    it('sorts and filters using searchable column values', () => {
        const items = [
            { id: '1', name: 'Alpha', category: 'Blue' },
            { id: '2', name: 'Beta', category: 'Red' },
            { id: '3', name: 'Gamma', category: 'Blue' },
        ];
        render(
            <ListVisualization
                items={items}
                getKey={(item) => {
                    return item.id;
                }}
                getSearchText={(item) => {
                    return item.name;
                }}
                groups={[]}
                columns={[
                    {
                        label: 'Name',
                        sortable: true,
                        filterable: true,
                        getValue: (item) => {
                            return item.name;
                        },
                    },
                    {
                        label: 'Category',
                        filterable: true,
                        getValue: (item) => {
                            return item.category;
                        },
                    },
                ]}
                renderRow={(item) => {
                    return (
                        <>
                            <TableCell>{item.name}</TableCell>
                            <TableCell>{item.category}</TableCell>
                        </>
                    );
                }}
                searchLabel="Search items"
                emptyMessage="No items"
                noResultsMessage="No matches"
            />,
        );
        fireEvent.click(screen.getByRole('button', { name: 'Sort Name ascending' }));
        fireEvent.click(screen.getByRole('button', { name: 'Sort Name descending' }));
        fireEvent.click(screen.getByRole('button', { name: 'Name options' }));
        expect(screen.getAllByRole('row')[1]).toHaveTextContent('Gamma');
        expect(screen.getByRole('columnheader', { name: /Name/ })).toHaveAttribute('aria-sort', 'descending');
        fireEvent.change(screen.getByLabelText('Search Name values'), { target: { value: 'alp' } });
        expect(screen.queryByRole('checkbox', { name: 'Beta' })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('checkbox', { name: 'Alpha' }));
        expect(screen.queryByText('Beta')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Clear filters' })).toBeEnabled();
        fireEvent.click(screen.getByRole('button', { name: /Name options/ }));
        fireEvent.click(screen.getByRole('button', { name: 'Category options' }));
        fireEvent.click(screen.getByRole('checkbox', { name: 'Red' }));
        expect(screen.getByText('No matches')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
        expect(screen.getByText('Beta')).toBeInTheDocument();
        fireEvent.change(screen.getByLabelText('Search items'), { target: { value: 'Gamma' } });
        fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
        expect(screen.getByLabelText('Search items')).toHaveValue('');
        expect(screen.getByText('Beta')).toBeInTheDocument();
    });
});
