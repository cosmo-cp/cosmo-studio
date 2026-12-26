'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useExperimentalFlag } from '@/features/experimental/flags';
import { WorkspaceMemoryPanel } from '@/features/workspace-memory';
import { useGetWorkspacesQuery } from '@/features/workspaces/workspaces-api';
import { Brain, FolderGit2, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';

export default function WorkspaceMemoryPage() {
    const enabled = useExperimentalFlag('workspaceMemory');
    const workspacesQuery = useGetWorkspacesQuery();
    const workspaces = workspacesQuery.data ?? [];
    const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string>('');

    useEffect(() => {
        if (!selectedWorkspaceId && workspaces.length > 0) {
            setSelectedWorkspaceId(workspaces[0].id);
        } else if (
            selectedWorkspaceId &&
            workspaces.length > 0 &&
            !workspaces.some((ws) => {
                return ws.id === selectedWorkspaceId;
            })
        ) {
            setSelectedWorkspaceId(workspaces[0].id);
        }
    }, [selectedWorkspaceId, workspaces]);

    if (enabled === undefined) {
        return (
            <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
                <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                Checking experimental feature availability...
            </div>
        );
    }

    if (!enabled) {
        return (
            <div className="flex flex-1 items-center justify-center p-6">
                <Card className="max-w-md">
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-base">
                            <Brain className="size-4" aria-hidden="true" />
                            <span>Workspace Memory is disabled</span>
                        </CardTitle>
                        <CardDescription>
                            Enable Workspace Memory (Preview) in Experimental settings to manage local project briefs,
                            decisions, knowledge, and handovers.
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        <Button asChild size="sm">
                            <Link href="/experimental" prefetch={false}>
                                Open Experimental settings
                            </Link>
                        </Button>
                    </CardContent>
                </Card>
            </div>
        );
    }

    const selectedWorkspace =
        workspaces.find((ws) => {
            return ws.id === selectedWorkspaceId;
        }) ?? null;

    return (
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-6">
            <div className="flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <h1 className="flex items-center gap-2 text-2xl font-semibold">
                        <Brain className="size-5" aria-hidden="true" />
                        <span>Workspace Memory</span>
                    </h1>
                    <p className="mt-1 text-sm text-muted-foreground">
                        Curate workspace-scoped context locally. Nothing is sent to a model without your explicit
                        review.
                    </p>
                </div>

                {workspaces.length > 0 && (
                    <Select value={selectedWorkspaceId} onValueChange={setSelectedWorkspaceId}>
                        <SelectTrigger aria-label="Select workspace" className="w-full sm:w-64">
                            <SelectValue placeholder="Choose a workspace" />
                        </SelectTrigger>
                        <SelectContent>
                            {workspaces.map((ws) => {
                                return (
                                    <SelectItem key={ws.id} value={ws.id}>
                                        {ws.name}
                                    </SelectItem>
                                );
                            })}
                        </SelectContent>
                    </Select>
                )}
            </div>

            {workspacesQuery.isLoading ? (
                <div className="flex items-center justify-center py-12 text-sm text-muted-foreground">
                    <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                    Loading workspaces...
                </div>
            ) : !selectedWorkspace ? (
                <Card className="mx-auto mt-8 max-w-md text-center">
                    <CardHeader>
                        <FolderGit2 className="mx-auto mb-2 size-8 text-muted-foreground" aria-hidden="true" />
                        <CardTitle className="text-base">No workspaces registered</CardTitle>
                        <CardDescription>
                            Register a project folder first to store and manage Workspace Memory.
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        <Button asChild size="sm" variant="outline">
                            <Link href="/settings/workspaces" prefetch={false}>
                                Manage workspaces
                            </Link>
                        </Button>
                    </CardContent>
                </Card>
            ) : (
                <WorkspaceMemoryPanel workspaceId={selectedWorkspace.id} workspaceName={selectedWorkspace.name} />
            )}
        </div>
    );
}
