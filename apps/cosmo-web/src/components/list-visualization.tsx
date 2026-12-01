'use client';

import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ArrowDownAZ, ArrowUpAZ, ArrowUpDown, ChevronDown, Search } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

type ListGroupOption<T> = {
    value: string;
    label: string;
    getGroup: (item: T) => { key: string; label: string };
};

type ListColumn<T> = {
    label: string;
    className?: string;
    getValue?: (item: T) => string;
    sortable?: boolean;
    filterable?: boolean;
};

type ListVisualizationProps<T> = {
    items: T[];
    getKey: (item: T) => string;
    getSearchText: (item: T) => string;
    compareItems?: (a: T, b: T) => number;
    groups: ListGroupOption<T>[];
    columns: ListColumn<T>[];
    renderRow: (item: T) => ReactNode;
    renderGroupActions?: (group: { key: string; label: string; items: T[]; groupBy: string }) => ReactNode;
    searchLabel: string;
    emptyMessage: string;
    noResultsMessage: string;
    hideEmpty?: boolean;
    toolbarAction?: ReactNode;
    selection?: {
        selectedKeys: string[];
        onChange: (keys: string[]) => void;
        isSelectable?: (item: T) => boolean;
        getLabel: (item: T) => string;
    };
    selectionAction?: ReactNode;
};

// Keeps each column's value search local to its menu.
function ColumnMenu({
    label,
    values,
    selected,
    sortable,
    filterable,
    sortDirection,
    onSort,
    onToggle,
    onClear,
}: {
    label: string;
    values: string[];
    selected: string[];
    sortable?: boolean;
    filterable?: boolean;
    sortDirection?: 'ascending' | 'descending';
    onSort: (direction: 'ascending' | 'descending') => void;
    onToggle: (value: string) => void;
    onClear: () => void;
}) {
    const [search, setSearch] = useState('');
    const nextDirection = sortDirection === 'ascending' ? 'descending' : 'ascending';
    return (
        <div className="inline-flex items-center">
            {filterable ? (
                <Popover>
                    <PopoverTrigger asChild>
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="-ml-2 h-8 gap-1 font-medium"
                            aria-label={`${label} options${selected.length ? `, ${selected.length} filters active` : ''}`}
                        >
                            {label}
                            <ChevronDown className="size-3" />
                            {selected.length > 0 && <span className="text-xs">({selected.length})</span>}
                        </Button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-56 space-y-2 p-2">
                        {filterable && (
                            <div className="space-y-2">
                                <Input
                                    aria-label={`Search ${label} values`}
                                    placeholder="Search values..."
                                    value={search}
                                    onChange={(event) => {
                                        return setSearch(event.target.value);
                                    }}
                                />
                                <div className="max-h-48 space-y-1 overflow-y-auto">
                                    {values
                                        .filter((value) => {
                                            return value.toLowerCase().includes(search.trim().toLowerCase());
                                        })
                                        .map((value) => {
                                            return (
                                                <label
                                                    key={value}
                                                    className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-muted"
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={selected.includes(value)}
                                                        onChange={() => {
                                                            return onToggle(value);
                                                        }}
                                                    />
                                                    <span className="break-words">{value}</span>
                                                </label>
                                            );
                                        })}
                                </div>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    disabled={!selected.length}
                                    onClick={onClear}
                                >
                                    Clear filter
                                </Button>
                            </div>
                        )}
                    </PopoverContent>
                </Popover>
            ) : (
                <span>{label}</span>
            )}
            {sortable && (
                <Tooltip>
                    <TooltipTrigger asChild>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Sort ${label} ${nextDirection}`}
                            onClick={() => {
                                return onSort(nextDirection);
                            }}
                        >
                            {sortDirection === 'ascending' ? (
                                <ArrowDownAZ className="size-4" />
                            ) : sortDirection === 'descending' ? (
                                <ArrowUpAZ className="size-4" />
                            ) : (
                                <ArrowUpDown className="size-4" />
                            )}
                        </Button>
                    </TooltipTrigger>
                    <TooltipContent>
                        Sort {label} {nextDirection}
                    </TooltipContent>
                </Tooltip>
            )}
        </div>
    );
}

// Provides consistent searching, grouping, and group action placement for settings lists.
export function ListVisualization<T>({
    items,
    getKey,
    getSearchText,
    compareItems,
    groups,
    columns,
    renderRow,
    renderGroupActions,
    searchLabel,
    emptyMessage,
    noResultsMessage,
    hideEmpty,
    toolbarAction,
    selection,
    selectionAction,
}: ListVisualizationProps<T>) {
    const [query, setQuery] = useState('');
    const [groupBy, setGroupBy] = useState('none');
    const groupId = useId();
    const [sort, setSort] = useState<{ column: string; direction: 'ascending' | 'descending' } | null>(null);
    const [filters, setFilters] = useState<Record<string, string[]>>({});
    const hasFilters =
        Boolean(query.trim()) ||
        Object.values(filters).some((values) => {
            return values.length > 0;
        });
    const visibleGroups = useMemo(() => {
        const grouped = new Map<string, { key: string; label: string; items: T[] }>();
        const grouping = groups.find((group) => {
            return group.value === groupBy;
        });
        const normalizedQuery = query.trim().toLowerCase();
        for (const item of items) {
            if (!getSearchText(item).toLowerCase().includes(normalizedQuery)) continue;
            if (
                columns.some((column) => {
                    const selected = filters[column.label];
                    return column.getValue && selected?.length && !selected.includes(column.getValue(item));
                })
            )
                continue;
            const { key, label } = grouping?.getGroup(item) ?? { key: '', label: '' };
            const group = grouped.get(key) ?? { key: key, label: label, items: [] };
            group.items.push(item);
            grouped.set(key, group);
        }
        return Array.from(grouped.values())
            .sort((a, b) => {
                return a.label.localeCompare(b.label);
            })
            .map((group) => {
                const sortColumn = columns.find((column) => {
                    return column.label === sort?.column;
                });
                group.items.sort((a, b) => {
                    const order =
                        sortColumn?.getValue && sort
                            ? sortColumn.getValue(a).localeCompare(sortColumn.getValue(b), undefined, {
                                  numeric: true,
                                  sensitivity: 'base',
                              }) * (sort.direction === 'ascending' ? 1 : -1)
                            : 0;
                    return order || compareItems?.(a, b) || 0;
                });
                return group;
            });
    }, [items, groups, groupBy, query, getSearchText, compareItems, columns, filters, sort]);

    return (
        <TooltipProvider>
            <>
                <div className="flex flex-wrap items-center gap-3">
                    {toolbarAction}
                    <div className="relative min-w-0 flex-1 sm:max-w-md">
                        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            aria-label={searchLabel}
                            value={query}
                            onChange={(event) => {
                                return setQuery(event.target.value);
                            }}
                            placeholder={`${searchLabel}...`}
                            className="pl-9"
                        />
                    </div>
                    {hasFilters && (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                                setQuery('');
                                setFilters({});
                            }}
                        >
                            Clear filters
                        </Button>
                    )}
                    <label className="ml-auto flex items-center gap-2 text-sm" htmlFor={groupId}>
                        Group by
                        <span className="relative inline-flex">
                            <select
                                id={groupId}
                                value={groupBy}
                                onChange={(event) => {
                                    return setGroupBy(event.target.value);
                                }}
                                className="h-9 min-w-32 appearance-none rounded-md border bg-background py-2 pr-9 pl-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                <option value="none">None</option>
                                {groups.map((group) => {
                                    return (
                                        <option key={group.value} value={group.value}>
                                            {group.label}
                                        </option>
                                    );
                                })}
                            </select>
                            <ChevronDown
                                aria-hidden="true"
                                className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
                            />
                        </span>
                    </label>
                    {selectionAction}
                </div>
                <div className="min-h-0 flex-1 overflow-auto">
                    {visibleGroups.length ? (
                        <div className="space-y-4">
                            {visibleGroups.map((group) => {
                                return (
                                    <section
                                        key={group.key}
                                        aria-label={groupBy !== 'none' ? group.label : undefined}
                                        className="rounded-md border"
                                    >
                                        {groupBy !== 'none' && (
                                            <div className="flex items-center justify-between gap-2 border-b bg-muted/30 px-4 py-2">
                                                <h2 className="text-sm font-medium">{group.label}</h2>
                                                {renderGroupActions?.({ ...group, groupBy: groupBy })}
                                            </div>
                                        )}
                                        <Table>
                                            <TableHeader>
                                                <TableRow>
                                                    {selection && (
                                                        <TableHead className="w-10">
                                                            <span className="sr-only">Select rows</span>
                                                        </TableHead>
                                                    )}
                                                    {columns.map((column) => {
                                                        return (
                                                            <TableHead
                                                                key={column.label}
                                                                className={column.className}
                                                                aria-sort={
                                                                    sort?.column === column.label
                                                                        ? sort.direction
                                                                        : undefined
                                                                }
                                                            >
                                                                {column.getValue &&
                                                                (column.sortable || column.filterable) ? (
                                                                    <ColumnMenu
                                                                        label={column.label}
                                                                        sortable={column.sortable}
                                                                        filterable={column.filterable}
                                                                        sortDirection={
                                                                            sort?.column === column.label
                                                                                ? sort.direction
                                                                                : undefined
                                                                        }
                                                                        values={Array.from(
                                                                            new Set(items.map(column.getValue)),
                                                                        ).sort((a, b) => {
                                                                            return a.localeCompare(b);
                                                                        })}
                                                                        selected={filters[column.label] || []}
                                                                        onSort={(direction) => {
                                                                            return setSort({
                                                                                column: column.label,
                                                                                direction: direction,
                                                                            });
                                                                        }}
                                                                        onToggle={(value) => {
                                                                            return setFilters((current) => {
                                                                                const selected =
                                                                                    current[column.label] || [];
                                                                                return {
                                                                                    ...current,
                                                                                    [column.label]: selected.includes(
                                                                                        value,
                                                                                    )
                                                                                        ? selected.filter((entry) => {
                                                                                              return entry !== value;
                                                                                          })
                                                                                        : [...selected, value],
                                                                                };
                                                                            });
                                                                        }}
                                                                        onClear={() => {
                                                                            return setFilters((current) => {
                                                                                return {
                                                                                    ...current,
                                                                                    [column.label]: [],
                                                                                };
                                                                            });
                                                                        }}
                                                                    />
                                                                ) : (
                                                                    column.label
                                                                )}
                                                            </TableHead>
                                                        );
                                                    })}
                                                </TableRow>
                                            </TableHeader>
                                            <TableBody>
                                                {group.items.map((item) => {
                                                    return (
                                                        <TableRow key={getKey(item)}>
                                                            {selection && (
                                                                <TableCell>
                                                                    {(selection.isSelectable?.(item) ?? true) && (
                                                                        <input
                                                                            type="checkbox"
                                                                            aria-label={selection.getLabel(item)}
                                                                            checked={selection.selectedKeys.includes(
                                                                                getKey(item),
                                                                            )}
                                                                            onChange={(event) => {
                                                                                const key = getKey(item);
                                                                                return selection.onChange(
                                                                                    event.target.checked
                                                                                        ? [
                                                                                              ...selection.selectedKeys,
                                                                                              key,
                                                                                          ]
                                                                                        : selection.selectedKeys.filter(
                                                                                              (selected) => {
                                                                                                  return (
                                                                                                      selected !== key
                                                                                                  );
                                                                                              },
                                                                                          ),
                                                                                );
                                                                            }}
                                                                        />
                                                                    )}
                                                                </TableCell>
                                                            )}
                                                            {renderRow(item)}
                                                        </TableRow>
                                                    );
                                                })}
                                            </TableBody>
                                        </Table>
                                    </section>
                                );
                            })}
                        </div>
                    ) : (
                        !hideEmpty && (
                            <div className="rounded-lg border border-dashed p-12 text-center text-sm text-muted-foreground">
                                {hasFilters ? noResultsMessage : emptyMessage}
                            </div>
                        )
                    )}
                </div>
            </>
        </TooltipProvider>
    );
}
