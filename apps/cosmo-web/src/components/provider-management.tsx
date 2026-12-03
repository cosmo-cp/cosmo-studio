'use client';

import { ConfirmDialog } from '@/components/confirm-dialog';
import ProviderIcon from '@/components/provider-icon';
import { ListVisualization } from '@/components/list-visualization';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { TableCell } from '@/components/ui/table';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Spinner as Loader } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useDeleteModelsMutation } from '@/features/providers/providers-api';
import { useProviderPageState } from '@/features/providers/use-provider-page-state';
import { ModelProviderTypeEnum } from 'core/database/schema/modelProviderSchema';
import { ProviderCatalogByType } from 'core/providerCatalog';
import { ArrowDownToLine, ArrowUpFromLine, Brain, Plus, SquarePen, Trash2, Wrench } from 'lucide-react';
import { useTheme } from 'next-themes';
import React, { useMemo, useState } from 'react';

export const ProviderInfo: Record<ModelProviderTypeEnum, { name: string; description: string }> = Object.values(
    ProviderCatalogByType,
).reduce(
    (acc, entry) => {
        acc[entry.type] = { name: entry.name, description: entry.description };
        return acc;
    },
    {} as Record<ModelProviderTypeEnum, { name: string; description: string }>,
);

export function ProviderManagement() {
    const { resolvedTheme } = useTheme();
    const {
        providers,
        isLoadingProviders,
        providersError,
        models,
        isOpen,
        error,
        isLoadingModels,
        isDeleting,
        deleteConfirmation,
        selectedProviderType,
        name,
        apiKey,
        apiUrl,
        config,
        editingProvider,
        selectedModels,
        providerSearch,
        filteredProviders,
        isLocalProvider,
        stepper,
        setName,
        setApiKey,
        setApiUrl,
        setConfig,
        setProviderSearch,
        handleDialogOpenChange,
        openCreateDialog,
        closeDialog,
        changeProviderType,
        advanceToModels,
        saveProviderDraft,
        editProvider,
        requestDeleteProvider,
        clearDeleteConfirmation,
        confirmDeleteProvider,
        toggleModel,
    } = useProviderPageState();

    const [deleteModels] = useDeleteModelsMutation();
    const [selectedModelsForDeletion, setSelectedModelsForDeletion] = useState<string[]>([]);
    const [confirmModelsOpen, setConfirmModelsOpen] = useState(false);
    const [deletingModels, setDeletingModels] = useState(false);

    const providerRows = useMemo(() => {
        return providers.flatMap<{
            provider: (typeof providers)[number];
            model: (typeof providers)[number]['models'][number] | null;
        }>((provider) => {
            return provider.models.length
                ? provider.models.map((model) => {
                      return { provider: provider, model: model };
                  })
                : [{ provider: provider, model: null }];
        });
    }, [providers]);

    const capabilityClassName = (isPresent: boolean) => {
        return isPresent ? 'text-green-600' : 'text-red-600';
    };

    const formatModality = (modality: string) => {
        return modality.toUpperCase() === 'PDF' ? 'PDF' : modality.charAt(0).toUpperCase() + modality.slice(1);
    };

    const renderCapabilityIcon = ({
        label,
        isPresent,
        icon,
    }: {
        label: string;
        isPresent: boolean;
        icon: React.ReactNode;
    }) => {
        return (
            <Tooltip>
                <TooltipTrigger asChild>
                    <button
                        type="button"
                        aria-label={`${label}: ${isPresent ? 'present' : 'absent'}`}
                        className={`${capabilityClassName(isPresent)} inline-flex items-center rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring`}
                    >
                        {icon}
                    </button>
                </TooltipTrigger>
                <TooltipContent>
                    <p>{label}</p>
                </TooltipContent>
            </Tooltip>
        );
    };

    if (isLoadingProviders && providers.length === 0) {
        return (
            <div className="flex items-center justify-center p-8 text-sm text-muted-foreground">
                <Loader className="mr-2 size-4" />
                Loading providers...
            </div>
        );
    }

    return (
        <TooltipProvider>
            <div className="flex min-h-0 flex-1 flex-col gap-4">
                {/* Page Header */}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                        <h2 className="text-lg font-medium">Providers</h2>
                        <p className="mt-1 text-xs text-muted-foreground">
                            Manage your AI provider configurations and API keys.
                        </p>
                    </div>
                </div>

                {/* Error Alert */}
                {providersError && (
                    <div
                        role="alert"
                        className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                    >
                        {providersError}
                    </div>
                )}

                <ListVisualization
                    toolbarAction={
                        <Button onClick={openCreateDialog} size="sm">
                            <Plus className="size-4" /> Add Provider
                        </Button>
                    }
                    items={providerRows}
                    selection={{
                        selectedKeys: selectedModelsForDeletion,
                        onChange: setSelectedModelsForDeletion,
                        isSelectable: ({ model }) => {
                            return Boolean(model);
                        },
                        getLabel: ({ model, provider }) => {
                            return `Select ${model?.name || model?.modelId} from ${provider.name}`;
                        },
                    }}
                    selectionAction={
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={!selectedModelsForDeletion.length || deletingModels}
                            onClick={() => {
                                return setConfirmModelsOpen(true);
                            }}
                        >
                            <Trash2 className="size-4" /> Delete
                            {selectedModelsForDeletion.length > 0 ? ` (${selectedModelsForDeletion.length})` : ''}
                        </Button>
                    }
                    getKey={({ provider, model }) => {
                        return model?.id || `empty:${provider.id}`;
                    }}
                    getSearchText={({ provider, model }) => {
                        return `${provider.name} ${provider.type} ${model?.name || ''} ${model?.modelId || ''}`;
                    }}
                    compareItems={(a, b) => {
                        return (
                            (a.model?.name || a.model?.modelId || '').localeCompare(
                                b.model?.name || b.model?.modelId || '',
                            ) || a.provider.name.localeCompare(b.provider.name)
                        );
                    }}
                    groups={[
                        {
                            value: 'type',
                            label: 'Provider type',
                            getGroup: ({ provider }) => {
                                return {
                                    key: provider.type,
                                    label: ProviderInfo[provider.type]?.name || provider.type,
                                };
                            },
                        },
                        {
                            value: 'provider',
                            label: 'Provider name',
                            getGroup: ({ provider }) => {
                                return { key: provider.id, label: provider.name };
                            },
                        },
                        {
                            value: 'model',
                            label: 'Model name',
                            getGroup: ({ model }) => {
                                const label = model?.name || model?.modelId || 'No models configured';
                                return { key: label.toLowerCase(), label: label };
                            },
                        },
                    ]}
                    columns={[
                        {
                            label: 'Model',
                            sortable: true,
                            filterable: true,
                            getValue: ({ model }) => {
                                return model?.name || model?.modelId || 'No models configured';
                            },
                        },
                        {
                            label: 'Provider',
                            sortable: true,
                            filterable: true,
                            getValue: ({ provider }) => {
                                return provider.name;
                            },
                        },
                        {
                            label: 'Type',
                            sortable: true,
                            filterable: true,
                            getValue: ({ provider }) => {
                                return ProviderInfo[provider.type]?.name || provider.type;
                            },
                        },
                        { label: 'Actions', className: 'w-[100px] text-right' },
                    ]}
                    searchLabel="Search providers or models"
                    emptyMessage="No providers added yet."
                    noResultsMessage="No providers or models match your search."
                    hideEmpty={Boolean(providersError)}
                    renderGroupActions={({ groupBy, items }) => {
                        return groupBy === 'provider' ? (
                            <Tooltip>
                                <TooltipTrigger asChild>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon-sm"
                                        aria-label={`Delete ${items[0].provider.name} group`}
                                        disabled={isDeleting === items[0].provider.id}
                                        onClick={() => {
                                            return requestDeleteProvider(items[0].provider.id);
                                        }}
                                    >
                                        <Trash2 className="size-4" />
                                    </Button>
                                </TooltipTrigger>
                                <TooltipContent>Delete provider</TooltipContent>
                            </Tooltip>
                        ) : null;
                    }}
                    renderRow={({ provider, model }) => {
                        return (
                            <>
                                <TableCell className="font-medium">
                                    {model ? (
                                        <>
                                            <span className="block">{model.name || model.modelId}</span>
                                            <span className="block break-all text-xs font-normal text-muted-foreground">
                                                {model.modelId}
                                            </span>
                                        </>
                                    ) : (
                                        <span className="text-xs font-normal text-muted-foreground">
                                            No models configured
                                        </span>
                                    )}
                                </TableCell>
                                <TableCell>{provider.name}</TableCell>
                                <TableCell className="text-xs text-muted-foreground">
                                    {ProviderInfo[provider.type]?.name || provider.type}
                                </TableCell>
                                <TableCell className="text-right whitespace-nowrap">
                                    <Tooltip>
                                        <TooltipTrigger asChild>
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="icon-sm"
                                                aria-label={`Edit ${provider.name}`}
                                                onClick={() => {
                                                    return editProvider(provider);
                                                }}
                                            >
                                                <SquarePen className="size-4" />
                                            </Button>
                                        </TooltipTrigger>
                                        <TooltipContent>Edit provider</TooltipContent>
                                    </Tooltip>
                                    <Tooltip>
                                        <TooltipTrigger asChild>
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="icon-sm"
                                                aria-label={`Delete ${provider.name}`}
                                                disabled={isDeleting === provider.id}
                                                onClick={() => {
                                                    return requestDeleteProvider(provider.id);
                                                }}
                                            >
                                                <Trash2 className="size-4" />
                                            </Button>
                                        </TooltipTrigger>
                                        <TooltipContent>Delete provider</TooltipContent>
                                    </Tooltip>
                                </TableCell>
                            </>
                        );
                    }}
                />

                {/* Add / Edit Dialog */}
                <Dialog open={isOpen} onOpenChange={handleDialogOpenChange}>
                    <DialogContent className="sm:max-w-[720px] max-h-[85dvh] p-6 overflow-hidden flex flex-col">
                        <DialogHeader>
                            <DialogTitle>{editingProvider ? 'Edit Provider' : 'Add Provider'}</DialogTitle>
                        </DialogHeader>
                        <div className="py-2">
                            {stepper.is('step-1') && (
                                <div className="space-y-4">
                                    <div>
                                        <p className="text-sm text-muted-foreground mb-2">Select a provider type:</p>
                                        <div className="space-y-2">
                                            <label className="text-sm font-medium" htmlFor="provider-search">
                                                Search
                                            </label>
                                            <input
                                                id="provider-search"
                                                type="text"
                                                placeholder="Search providers"
                                                value={providerSearch}
                                                onChange={(e) => {
                                                    return setProviderSearch(e.target.value);
                                                }}
                                                className="w-full px-3 py-2 border rounded-md bg-background text-sm"
                                            />
                                        </div>
                                    </div>
                                    <ScrollArea type="always" className="h-[50dvh] rounded-md border w-full">
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-2">
                                            {filteredProviders.map((providerType) => {
                                                const info = ProviderInfo[providerType.type];
                                                return (
                                                    <button
                                                        key={providerType.type}
                                                        type="button"
                                                        onClick={() => {
                                                            return changeProviderType(providerType.type);
                                                        }}
                                                        className={`w-full flex items-center gap-3 p-3 border rounded-lg transition-colors text-left ${selectedProviderType === providerType.type ? 'bg-secondary text-secondary-foreground' : 'hover:bg-accent'}`}
                                                    >
                                                        <ProviderIcon
                                                            type={providerType.type}
                                                            theme={resolvedTheme}
                                                            size={40}
                                                        />
                                                        <div>
                                                            <p className="text-sm font-medium">{info.name}</p>
                                                            <p className="text-xs text-muted-foreground">
                                                                {info.description}
                                                            </p>
                                                        </div>
                                                    </button>
                                                );
                                            })}
                                            {filteredProviders.length === 0 && (
                                                <div className="col-span-full text-sm text-muted-foreground px-2 py-4 text-center">
                                                    No providers match your search.
                                                </div>
                                            )}
                                        </div>
                                    </ScrollArea>
                                </div>
                            )}
                            {selectedProviderType && stepper.is('step-2') && (
                                <div className="space-y-4 pr-2 max-h-[60dvh] overflow-y-auto">
                                    <div className="flex items-center gap-2 pb-2 border-b">
                                        <ProviderIcon type={selectedProviderType} theme={resolvedTheme} size={32} />
                                        <div>
                                            <p className="text-sm font-medium">
                                                {ProviderInfo[selectedProviderType].name}
                                            </p>
                                        </div>
                                    </div>
                                    <div className="space-y-2">
                                        <label className="text-sm font-medium">Name(Unique)</label>
                                        <input
                                            type="text"
                                            placeholder="Display name (e.g., My OpenAI Account)"
                                            value={name}
                                            onChange={(e) => {
                                                return setName(e.target.value);
                                            }}
                                            className="w-full px-3 py-2 border rounded-md bg-background text-sm"
                                        />
                                    </div>

                                    {!isLocalProvider && (
                                        <div className="space-y-2">
                                            <label className="text-sm font-medium">API Key *</label>
                                            <input
                                                type="password"
                                                placeholder={
                                                    editingProvider
                                                        ? 'Leave blank to keep the current key'
                                                        : 'Enter your API key'
                                                }
                                                value={apiKey}
                                                onChange={(e) => {
                                                    return setApiKey(e.target.value);
                                                }}
                                                required={!editingProvider}
                                                className="w-full px-3 py-2 border rounded-md bg-background text-sm"
                                            />
                                        </div>
                                    )}

                                    {(ProviderCatalogByType[selectedProviderType].fields ?? []).map((field) => {
                                        return (
                                            <div key={field.key} className="space-y-2">
                                                <label
                                                    htmlFor={`provider-field-${field.key}`}
                                                    className="text-sm font-medium"
                                                >
                                                    {field.label}
                                                    {field.required ? ' *' : ''}
                                                </label>
                                                <input
                                                    id={`provider-field-${field.key}`}
                                                    type="text"
                                                    placeholder={field.placeholder}
                                                    value={config[field.key] ?? ''}
                                                    required={field.required}
                                                    onChange={(event) => {
                                                        return setConfig((current) => {
                                                            return { ...current, [field.key]: event.target.value };
                                                        });
                                                    }}
                                                    className="w-full px-3 py-2 border rounded-md bg-background text-sm"
                                                />
                                            </div>
                                        );
                                    })}

                                    {selectedProviderType === ModelProviderTypeEnum.CUSTOM && (
                                        <div className="space-y-2">
                                            <label className="text-sm font-medium">API URL *</label>
                                            <input
                                                type="url"
                                                placeholder="https://api.example.com/v1"
                                                value={apiUrl}
                                                onChange={(e) => {
                                                    return setApiUrl(e.target.value);
                                                }}
                                                required={selectedProviderType === ModelProviderTypeEnum.CUSTOM}
                                                className="w-full px-3 py-2 border rounded-md bg-background text-sm"
                                            />
                                        </div>
                                    )}

                                    {selectedProviderType !== ModelProviderTypeEnum.CUSTOM && (
                                        <div className="space-y-2">
                                            <label className="text-sm font-medium">API URL (optional)</label>
                                            <input
                                                type="url"
                                                placeholder="Leave blank for default"
                                                value={apiUrl}
                                                onChange={(e) => {
                                                    return setApiUrl(e.target.value);
                                                }}
                                                className="w-full px-3 py-2 border rounded-md bg-background text-sm"
                                            />
                                        </div>
                                    )}
                                </div>
                            )}
                            {stepper.is('step-3') && (
                                <div className="space-y-4">
                                    <ScrollArea type="always" className="h-[50dvh] rounded-md border w-full">
                                        {isLoadingModels ? (
                                            <Loader />
                                        ) : models.length === 0 ? (
                                            <div className="p-3 text-sm text-muted-foreground">
                                                No models available.
                                            </div>
                                        ) : (
                                            models.map((model) => {
                                                return (
                                                    <div
                                                        key={model.modelId}
                                                        className="flex items-start justify-between gap-3 p-2"
                                                    >
                                                        <div className="flex items-center space-x-2 min-w-0">
                                                            <input
                                                                type="checkbox"
                                                                id={model.modelId}
                                                                name={model.modelId}
                                                                checked={selectedModels.some((m) => {
                                                                    return m.modelId === model.modelId;
                                                                })}
                                                                onChange={() => {
                                                                    return toggleModel(model.modelId);
                                                                }}
                                                            />
                                                            <label
                                                                htmlFor={model.modelId}
                                                                className="text-sm font-medium cursor-pointer truncate"
                                                            >
                                                                {model.name}
                                                            </label>
                                                        </div>
                                                        <div className="flex flex-col items-end gap-1 shrink-0">
                                                            <div className="flex items-center gap-2">
                                                                {renderCapabilityIcon({
                                                                    label: 'Tool call',
                                                                    isPresent: Boolean(model.toolCall),
                                                                    icon: (
                                                                        <Wrench className="size-4" aria-hidden="true" />
                                                                    ),
                                                                })}
                                                                {renderCapabilityIcon({
                                                                    label: 'Reasoning',
                                                                    isPresent: Boolean(model.reasoning),
                                                                    icon: (
                                                                        <Brain className="size-4" aria-hidden="true" />
                                                                    ),
                                                                })}
                                                            </div>
                                                            <div className="flex items-center gap-2 text-xs">
                                                                <span
                                                                    className={`inline-flex items-center gap-1 ${capabilityClassName(model.inputModalities.length > 0)}`}
                                                                >
                                                                    <ArrowDownToLine
                                                                        className="size-3.5"
                                                                        aria-hidden="true"
                                                                    />
                                                                    {model.inputModalities.length > 0
                                                                        ? model.inputModalities
                                                                              .map(formatModality)
                                                                              .join(', ')
                                                                        : 'None'}
                                                                </span>
                                                                <span
                                                                    className={`inline-flex items-center gap-1 ${capabilityClassName(model.outputModalities.length > 0)}`}
                                                                >
                                                                    <ArrowUpFromLine
                                                                        className="size-3.5"
                                                                        aria-hidden="true"
                                                                    />
                                                                    {model.outputModalities.length > 0
                                                                        ? model.outputModalities
                                                                              .map(formatModality)
                                                                              .join(', ')
                                                                        : 'None'}
                                                                </span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                );
                                            })
                                        )}
                                    </ScrollArea>
                                </div>
                            )}
                        </div>
                        <div className="mt-2 space-y-4">
                            {error && (
                                <div className="p-2 bg-red-500/10 border border-red-500/30 rounded text-xs text-red-600">
                                    {error}
                                </div>
                            )}
                            <DialogFooter>
                                {!stepper.isFirst && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        onClick={() => {
                                            return stepper.prev();
                                        }}
                                    >
                                        Prev
                                    </Button>
                                )}
                                {!stepper.isLast && !(selectedProviderType === ModelProviderTypeEnum.CUSTOM) && (
                                    <Button
                                        type="button"
                                        disabled={stepper.current.id === 'step-1' && !selectedProviderType}
                                        onClick={() => {
                                            if (stepper.current.id === 'step-2') {
                                                advanceToModels();
                                                return;
                                            }
                                            stepper.next();
                                        }}
                                    >
                                        Next
                                    </Button>
                                )}
                                {(stepper.isLast ||
                                    (stepper.current.id === 'step-2' &&
                                        selectedProviderType === ModelProviderTypeEnum.CUSTOM)) && (
                                    <Button
                                        type="button"
                                        onClick={(event) => {
                                            return void saveProviderDraft(event);
                                        }}
                                    >
                                        Save
                                    </Button>
                                )}
                                <Button type="button" variant="outline" onClick={closeDialog}>
                                    Cancel
                                </Button>
                            </DialogFooter>
                        </div>
                    </DialogContent>
                </Dialog>

                <ConfirmDialog
                    open={confirmModelsOpen}
                    onOpenChange={setConfirmModelsOpen}
                    title="Delete selected models"
                    description={`Delete ${selectedModelsForDeletion.length} selected model(s)? Provider configurations will remain.`}
                    confirmText="Delete models"
                    variant="destructive"
                    onConfirm={() => {
                        setDeletingModels(true);
                        void deleteModels(selectedModelsForDeletion)
                            .then((result) => {
                                if ('data' in result) setSelectedModelsForDeletion([]);
                            })
                            .finally(() => {
                                return setDeletingModels(false);
                            });
                    }}
                />

                <ConfirmDialog
                    open={deleteConfirmation.isOpen}
                    onOpenChange={(open) => {
                        if (!open) {
                            clearDeleteConfirmation();
                        }
                    }}
                    title="Delete Provider"
                    description="Are you sure you want to delete this provider? This action cannot be undone."
                    confirmText="Delete"
                    variant="destructive"
                    onConfirm={confirmDeleteProvider}
                />
            </div>
        </TooltipProvider>
    );
}
