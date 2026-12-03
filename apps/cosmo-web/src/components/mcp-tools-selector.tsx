'use client';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Checkbox } from '@/components/ui/checkbox';
import { Separator } from '@/components/ui/separator';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useGetMcpToolCatalogQuery } from '@/features/mcp-servers/mcp-servers-api';
import { ChevronUp, RefreshCw, Wrench } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

export function McpToolsSelector({
    excluded,
    onToggle,
    allowedServerIds,
}: {
    excluded: { serverId: string; name: string }[];
    onToggle: (serverId: string, name: string) => void;
    allowedServerIds?: string[];
}) {
    const [isOpen, setIsOpen] = useState(false);
    const { data, isFetching, refetch } = useGetMcpToolCatalogQuery(undefined, {
        skip: !isOpen,
    });
    const servers = (data?.servers ?? []).filter((server) => {
        return !allowedServerIds || allowedServerIds.includes(server.id);
    });
    const serverTools = data?.toolsByServerId ?? {};
    const totalTools = servers.reduce((acc, server) => {
        return acc + (serverTools[server.id]?.length ?? 0);
    }, 0);
    const enabledServersCount = servers.length;

    return (
        <Popover open={isOpen} onOpenChange={setIsOpen}>
            <TooltipProvider>
                <Tooltip>
                    <TooltipTrigger asChild>
                        <PopoverTrigger asChild>
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 px-3 flex items-center gap-2 border border-border/40 bg-background/50 hover:bg-accent/50 text-muted-foreground hover:text-foreground transition-all duration-200"
                            >
                                <Wrench className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                                <span className="text-xs font-medium">Tools</span>
                                {totalTools > 0 && (
                                    <Badge
                                        variant="secondary"
                                        className="h-5 px-1.5 min-w-[20px] justify-center text-[10px] bg-accent/50"
                                    >
                                        {totalTools}
                                    </Badge>
                                )}
                                <ChevronUp className="h-3.5 w-3.5 opacity-50" />
                            </Button>
                        </PopoverTrigger>
                    </TooltipTrigger>
                    <TooltipContent side="top" align="center">
                        <p>Available MCP Tools</p>
                    </TooltipContent>
                </Tooltip>
            </TooltipProvider>

            <PopoverContent
                align="end"
                className="w-80 max-w-[calc(100vw-2rem)] overflow-hidden p-0"
                side="top"
                sideOffset={8}
            >
                <div className="flex items-center justify-between gap-3 px-4 py-1.5">
                    <h3 className="text-sm font-semibold tracking-tight">Active MCP Tools</h3>
                    <TooltipProvider>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
                                    onClick={() => {
                                        void refetch();
                                    }}
                                    disabled={isFetching}
                                >
                                    <span className="sr-only">Refresh MCP tools</span>
                                    <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
                                </Button>
                            </TooltipTrigger>
                            <TooltipContent>Refresh MCP tools</TooltipContent>
                        </Tooltip>
                    </TooltipProvider>
                </div>
                <Separator />

                {enabledServersCount === 0 ? (
                    <div className="flex flex-col items-center px-6 py-8 text-center">
                        <div className="mb-3 flex size-10 items-center justify-center rounded-full bg-muted">
                            <Wrench className="size-5 text-muted-foreground" />
                        </div>
                        <p className="text-sm font-medium">
                            {isFetching ? 'Loading MCP tools…' : 'No enabled MCP servers'}
                        </p>
                        {!isFetching && (
                            <>
                                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                                    Enable a server in Settings to make its tools available.
                                </p>
                                <Button
                                    asChild
                                    variant="outline"
                                    size="sm"
                                    className="mt-4"
                                    onClick={() => {
                                        return setIsOpen(false);
                                    }}
                                >
                                    <Link href="/settings/mcp-server">MCP server settings</Link>
                                </Button>
                            </>
                        )}
                    </div>
                ) : (
                    <>
                        <ScrollArea className="h-[350px]">
                            <div className="space-y-4 p-3">
                                {servers.map((server) => {
                                    return (
                                        <div key={server.id} className="space-y-2">
                                            <div className="flex items-center justify-between px-2">
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <span className="truncate text-xs font-semibold">
                                                        {server.name}
                                                    </span>
                                                </div>
                                                {serverTools[server.id] && (
                                                    <Badge
                                                        variant="outline"
                                                        className="text-[10px] px-1.5 py-0 h-4 font-normal"
                                                    >
                                                        {serverTools[server.id].length} tools
                                                    </Badge>
                                                )}
                                            </div>

                                            <div className="grid gap-1">
                                                {isFetching && !serverTools[server.id] ? (
                                                    <div className="px-2 py-1 text-[11px] text-muted-foreground">
                                                        Loading tools...
                                                    </div>
                                                ) : serverTools[server.id]?.length === 0 ? (
                                                    <div className="px-2 py-1 text-[11px] text-muted-foreground italic">
                                                        No tools available for this server.
                                                    </div>
                                                ) : (
                                                    serverTools[server.id]?.map((tool) => {
                                                        return (
                                                            <label
                                                                key={tool.name}
                                                                className="flex cursor-pointer flex-col gap-1 rounded-md px-2.5 py-2 hover:bg-accent"
                                                            >
                                                                <div className="flex items-center gap-2">
                                                                    <Checkbox
                                                                        checked={
                                                                            !excluded.some((item) => {
                                                                                return (
                                                                                    item.serverId === server.id &&
                                                                                    item.name === tool.name
                                                                                );
                                                                            })
                                                                        }
                                                                        onCheckedChange={() => {
                                                                            return onToggle(server.id, tool.name);
                                                                        }}
                                                                        aria-label={`${server.name}: ${tool.name}`}
                                                                    />
                                                                    <span className="min-w-0 break-all text-xs font-medium">
                                                                        {tool.name}
                                                                    </span>
                                                                </div>
                                                                {(tool.description || tool.title) && (
                                                                    <p className="line-clamp-2 pl-6 text-xs leading-relaxed text-muted-foreground">
                                                                        {tool.description || tool.title}
                                                                    </p>
                                                                )}
                                                            </label>
                                                        );
                                                    })
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </ScrollArea>

                        <Separator />
                        <div className="px-4 py-3">
                            <p className="text-xs leading-relaxed text-muted-foreground">
                                AI can use selected tools when needed.
                            </p>
                        </div>
                    </>
                )}
            </PopoverContent>
        </Popover>
    );
}
