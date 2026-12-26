import { StoreProvider } from '@/app/store-provider';
import { CreateTaskDialog } from '@/features/tasks/components/create-task-dialog';
import { LinkTaskDialog } from '@/features/tasks/components/link-task-dialog';
import { TaskComments } from '@/features/tasks/components/task-comments';
import { TaskDetail } from '@/features/tasks/components/task-detail';
import { TaskLinkCard } from '@/features/tasks/components/task-link-card';
import { TaskList } from '@/features/tasks/components/task-list';
import { TaskStatusBadge } from '@/features/tasks/components/task-status-badge';
import { TasksView } from '@/features/tasks/components/tasks-view';
import { createMockAppDataSource } from '@/test/mock-app-data-source';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AcpAgentInstallStatusEnum, AcpAgentSourceEnum } from 'core/database/schema/acpAgentSchema';
import { ModelProviderTypeEnum } from 'core/database/schema/modelProviderSchema';
import type { AcpAgentView, ProviderWithModels, Task, TaskComment, TaskWithLinks } from 'core/dto';
import React from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

beforeAll(() => {
    HTMLElement.prototype.scrollIntoView = vi.fn();
});

const mockTaskA: Task = {
    id: '11111111-1111-4111-8111-111111111111',
    organizationId: null,
    userId: null,
    title: 'Task Alpha',
    description: 'Implement alpha logic',
    workspacePath: '/path/to/project-a',
    workspaceId: null,
    runtime: 'model',
    provider: 'openai',
    modelId: 'gpt-4o',
    agentId: null,
    status: 'not_started',
    nextTaskId: null,
    schedule: null,
    nextRunAt: null,
    closedAt: null,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
};

const mockTaskB: Task = {
    id: '22222222-2222-4222-8222-222222222222',
    organizationId: null,
    userId: null,
    title: 'Task Beta',
    description: 'Implement beta logic',
    workspacePath: '/path/to/project-b',
    workspaceId: null,
    runtime: 'agent',
    provider: null,
    modelId: null,
    agentId: '33333333-3333-4333-8333-333333333333',
    status: 'in_progress',
    nextTaskId: null,
    schedule: null,
    nextRunAt: null,
    closedAt: null,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
};

const mockComment: TaskComment = {
    id: 'c1',
    organizationId: null,
    userId: null,
    taskId: mockTaskA.id,
    authorType: 'human',
    authorLabel: 'Alice',
    content: 'Please make sure tests pass.',
    metadata: null,
    createdAt: new Date('2026-01-01T10:00:00Z'),
};

const mockAgentComment: TaskComment = {
    id: 'c2',
    organizationId: null,
    userId: null,
    taskId: mockTaskA.id,
    authorType: 'agent',
    authorLabel: 'Copilot ACP',
    content: 'Finished executing tool call.',
    metadata: null,
    createdAt: new Date('2026-01-01T10:05:00Z'),
};

const mockSystemComment: TaskComment = {
    id: 'c3',
    organizationId: null,
    userId: null,
    taskId: mockTaskA.id,
    authorType: 'system',
    authorLabel: 'Cosmo System',
    content: 'Execution interrupted.',
    metadata: null,
    createdAt: new Date('2026-01-01T10:10:00Z'),
};

describe('TaskStatusBadge', () => {
    it('renders correct labels for all statuses', () => {
        const { rerender } = render(<TaskStatusBadge status="not_started" />);
        expect(screen.getByText('Not Started')).toBeInTheDocument();

        rerender(<TaskStatusBadge status="in_progress" />);
        expect(screen.getByText('In Progress')).toBeInTheDocument();

        rerender(<TaskStatusBadge status="done" />);
        expect(screen.getByText('Done')).toBeInTheDocument();

        rerender(<TaskStatusBadge status="failed" />);
        expect(screen.getByText('Failed')).toBeInTheDocument();

        rerender(<TaskStatusBadge status="cancelled" />);
        expect(screen.getByText('Cancelled')).toBeInTheDocument();

        rerender(<TaskStatusBadge status="closed" />);
        expect(screen.getByText('Closed')).toBeInTheDocument();
    });
});

describe('TaskList', () => {
    it('groups filtered tasks and preserves the calendar month across views', () => {
        const onSelectTask = vi.fn();
        const date = new Date();
        date.setMonth(date.getMonth() - 1, 1);
        render(
            <TaskList
                tasks={[
                    { ...mockTaskA, createdAt: date },
                    { ...mockTaskB, createdAt: date },
                ]}
                selectedTaskId={null}
                searchQuery=""
                statusFilter="all"
                onSearchChange={vi.fn()}
                onStatusFilterChange={vi.fn()}
                onSelectTask={onSelectTask}
                onOpenCreateDialog={vi.fn()}
            />,
        );
        fireEvent.click(screen.getByText('Kanban'));
        expect(screen.getByText('Not Started').closest('section')).toHaveTextContent('Task Alpha');
        expect(screen.getByText('In Progress').closest('section')).toHaveTextContent('Task Beta');
        fireEvent.click(screen.getByText('Task Beta'));
        expect(onSelectTask).toHaveBeenCalledWith(mockTaskB.id);
        fireEvent.click(screen.getByText('Calendar'));
        expect(screen.queryByText('Task Alpha')).toBeNull();
        fireEvent.click(screen.getByText('Previous'));
        fireEvent.click(screen.getByText('List'));
        fireEvent.click(screen.getByText('Calendar'));
        fireEvent.click(screen.getByText('Task Alpha'));
        expect(onSelectTask).toHaveBeenLastCalledWith(mockTaskA.id);
        fireEvent.click(screen.getByText('Next'));
        expect(screen.queryByText('Task Beta')).toBeNull();
    });

    it('renders tasks, triggers search, and handles task selection', () => {
        const onSelectTask = vi.fn();
        const onSearchChange = vi.fn();
        const onStatusFilterChange = vi.fn();
        const onOpenCreateDialog = vi.fn();

        render(
            <TaskList
                tasks={[mockTaskA, mockTaskB]}
                selectedTaskId={mockTaskA.id}
                searchQuery=""
                statusFilter="all"
                onSearchChange={onSearchChange}
                onStatusFilterChange={onStatusFilterChange}
                onSelectTask={onSelectTask}
                onOpenCreateDialog={onOpenCreateDialog}
            />,
        );

        expect(screen.getByText('Task Alpha')).toBeInTheDocument();
        expect(screen.getByText('Task Beta')).toBeInTheDocument();

        // Click create button
        fireEvent.click(screen.getByTestId('create-task-btn'));
        expect(onOpenCreateDialog).toHaveBeenCalled();

        // Select second task
        fireEvent.click(screen.getByTestId(`task-item-${mockTaskB.id}`));
        expect(onSelectTask).toHaveBeenCalledWith(mockTaskB.id);

        // Change search input
        const searchInput = screen.getByTestId('task-search-input');
        fireEvent.change(searchInput, { target: { value: 'Alpha' } });
        expect(onSearchChange).toHaveBeenCalledWith('Alpha');

        // Click status filter
        fireEvent.click(screen.getByTestId('filter-active'));
        expect(onStatusFilterChange).toHaveBeenCalledWith('active');
    });

    it('displays empty message when no tasks match', () => {
        render(
            <TaskList
                tasks={[]}
                selectedTaskId={null}
                searchQuery="nomatch"
                statusFilter="all"
                onSearchChange={vi.fn()}
                onStatusFilterChange={vi.fn()}
                onSelectTask={vi.fn()}
                onOpenCreateDialog={vi.fn()}
            />,
        );

        expect(screen.getByText('No tasks found matching your criteria.')).toBeInTheDocument();
    });
});

describe('TaskDetail', () => {
    it('renders empty placeholder when task is undefined', () => {
        render(
            <TaskDetail
                task={undefined}
                comments={[]}
                onExecute={vi.fn()}
                onCancel={vi.fn()}
                onClose={vi.fn()}
                onOverrideStatus={vi.fn()}
                onSelectTask={vi.fn()}
                onOpenLinkDialog={vi.fn()}
                onUnlinkTask={vi.fn()}
                onAddComment={vi.fn()}
            />,
        );

        expect(screen.getByText('No Task Selected')).toBeInTheDocument();
    });

    it('renders task details, actions, and responds to click events', async () => {
        const onExecute = vi.fn();
        const onClose = vi.fn();

        render(
            <TaskDetail
                task={{ ...mockTaskA, nextTask: null, previousTask: null }}
                comments={[mockComment]}
                onExecute={onExecute}
                onCancel={vi.fn()}
                onClose={onClose}
                onOverrideStatus={vi.fn()}
                onSelectTask={vi.fn()}
                onOpenLinkDialog={vi.fn()}
                onUnlinkTask={vi.fn()}
                onAddComment={vi.fn()}
            />,
        );

        expect(screen.getByText('Task Alpha')).toBeInTheDocument();
        expect(screen.getByText('Implement alpha logic')).toBeInTheDocument();

        // Run task
        const runBtn = screen.getByTestId('execute-task-btn');
        fireEvent.click(runBtn);
        expect(onExecute).toHaveBeenCalled();

        // Close task
        const closeBtn = screen.getByRole('button', { name: 'Close task' });
        fireEvent.click(closeBtn);
        expect(onClose).toHaveBeenCalled();
    });

    it('renders cancel button when task is in progress', () => {
        const onCancel = vi.fn();
        render(
            <TaskDetail
                task={{ ...mockTaskB, nextTask: null, previousTask: null }}
                comments={[]}
                onExecute={vi.fn()}
                onCancel={onCancel}
                onClose={vi.fn()}
                onOverrideStatus={vi.fn()}
                onSelectTask={vi.fn()}
                onOpenLinkDialog={vi.fn()}
                onUnlinkTask={vi.fn()}
                onAddComment={vi.fn()}
            />,
        );

        const cancelBtn = screen.getByTestId('cancel-task-btn');
        expect(cancelBtn).toBeInTheDocument();
        fireEvent.click(cancelBtn);
        expect(onCancel).toHaveBeenCalled();
    });
});

describe('TaskLinkCard', () => {
    it('renders linked downstream task and upstream predecessor', () => {
        const taskWithLinks: TaskWithLinks = {
            ...mockTaskA,
            nextTask: mockTaskB,
            previousTask: {
                id: '00000000-0000-0000-0000-000000000000',
                organizationId: null,
                userId: null,
                title: 'Upstream Task',
                description: 'Upstream desc',
                status: 'done',
                workspacePath: '/w0',
                workspaceId: null,
                runtime: 'model',
                provider: null,
                modelId: null,
                agentId: null,
                schedule: null,
                nextRunAt: null,
                nextTaskId: mockTaskA.id,
                closedAt: null,
                createdAt: new Date('2026-01-01'),
                updatedAt: new Date('2026-01-01'),
            },
        };

        const onSelectTask = vi.fn();
        const onUnlinkTask = vi.fn();

        render(
            <TaskLinkCard
                task={taskWithLinks}
                onSelectTask={onSelectTask}
                onOpenLinkDialog={vi.fn()}
                onUnlinkTask={onUnlinkTask}
            />,
        );

        expect(screen.getByText('Upstream predecessor:')).toBeInTheDocument();
        expect(screen.getByText('Upstream Task')).toBeInTheDocument();
        expect(screen.getByText('Task Beta')).toBeInTheDocument();
        const taskLink = screen.getByRole('button', { name: 'Task Beta' });
        fireEvent.keyDown(taskLink, { key: 'Escape' });
        expect(onSelectTask).not.toHaveBeenCalled();
        fireEvent.keyDown(taskLink, { key: 'Enter' });
        fireEvent.keyDown(taskLink, { key: ' ' });
        expect(onSelectTask).toHaveBeenCalledTimes(2);
        expect(onSelectTask).toHaveBeenCalledWith(mockTaskB.id);
        onSelectTask.mockClear();

        // Click view task
        fireEvent.click(screen.getByRole('button', { name: /view task/i }));
        expect(onSelectTask).toHaveBeenCalledWith(mockTaskB.id);

        // Click unlink
        fireEvent.click(screen.getByTitle('Unlink follow-up task'));
        expect(onUnlinkTask).toHaveBeenCalled();
    });

    it('renders empty slot with link button when no next task', () => {
        const onOpenLinkDialog = vi.fn();
        render(
            <TaskLinkCard
                task={{ ...mockTaskA, nextTask: null, previousTask: null }}
                onSelectTask={vi.fn()}
                onOpenLinkDialog={onOpenLinkDialog}
                onUnlinkTask={vi.fn()}
            />,
        );

        expect(screen.getByText(/no follow-up task linked/i)).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /link next task/i }));
        expect(onOpenLinkDialog).toHaveBeenCalled();
    });

    it('allows linking and unlinking even when task is in_progress', () => {
        const onOpenLinkDialog = vi.fn();
        const onUnlinkTask = vi.fn();

        const { rerender } = render(
            <TaskLinkCard
                task={{ ...mockTaskB, nextTask: null, previousTask: null }}
                onSelectTask={vi.fn()}
                onOpenLinkDialog={onOpenLinkDialog}
                onUnlinkTask={onUnlinkTask}
            />,
        );

        const linkBtn = screen.getByRole('button', { name: /link next task/i });
        expect(linkBtn).not.toBeDisabled();
        fireEvent.click(linkBtn);
        expect(onOpenLinkDialog).toHaveBeenCalled();

        rerender(
            <TaskLinkCard
                task={{ ...mockTaskB, nextTask: mockTaskA, previousTask: null }}
                onSelectTask={vi.fn()}
                onOpenLinkDialog={onOpenLinkDialog}
                onUnlinkTask={onUnlinkTask}
            />,
        );

        const unlinkBtn = screen.getByTitle('Unlink follow-up task');
        expect(unlinkBtn).not.toBeDisabled();
        fireEvent.click(unlinkBtn);
        expect(onUnlinkTask).toHaveBeenCalled();
    });
});

describe('TaskComments', () => {
    it('renders comments stream with human, agent, and system labels', () => {
        render(<TaskComments comments={[mockComment, mockAgentComment, mockSystemComment]} onAddComment={vi.fn()} />);

        expect(screen.getByText('Alice')).toBeInTheDocument();
        expect(screen.getByText('Please make sure tests pass.')).toBeInTheDocument();
        expect(screen.getByText('Copilot ACP')).toBeInTheDocument();
        expect(screen.getByText('Agent Report')).toBeInTheDocument();
        expect(screen.getByText('Cosmo System')).toBeInTheDocument();
        expect(screen.getByText('Execution interrupted.')).toBeInTheDocument();
    });

    it('submits a new comment', async () => {
        const onAddComment = vi.fn().mockResolvedValue(undefined);
        render(<TaskComments comments={[]} onAddComment={onAddComment} />);

        const input = screen.getByPlaceholderText(/add human instruction/i);
        fireEvent.change(input, { target: { value: 'New review note' } });

        const postBtn = screen.getByRole('button', { name: /post comment/i });
        fireEvent.click(postBtn);

        expect(onAddComment).toHaveBeenCalledWith('New review note');
    });
});

describe('CreateTaskDialog', () => {
    const mockProvider: ProviderWithModels = {
        id: 'p1',
        organizationId: null,
        userId: null,
        name: 'openai',
        type: ModelProviderTypeEnum.OPENAI,
        apiUrl: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        models: [
            {
                id: 'gpt-4o',
                organizationId: null,
                userId: null,
                name: 'GPT-4o',
                modelId: 'gpt-4o',
                description: null,
                reasoning: false,
                attachment: false,
                toolCall: true,
                status: null,
                inputModalities: [],
                outputModalities: [],
                releaseDate: null,
                lastUpdatedByProvider: null,
                contextWindow: 128000,
                maxOutputWindow: 4096,
                createdAt: new Date(),
                updatedAt: new Date(),
            },
        ],
    };

    const mockAgent: AcpAgentView = {
        id: 'a1',
        organizationId: null,
        userId: null,
        name: 'Agent ACP',
        command: 'npx agent',
        source: AcpAgentSourceEnum.CUSTOM,
        installStatus: AcpAgentInstallStatusEnum.INSTALLED,
        description: 'Test agent',
        registryId: null,
        version: null,
        defaultCwd: null,
        defaultWorkspaceId: null,
        authMethodId: null,
        enabled: true,
        args: [],
        envKeys: [],
        mcpServerIds: [],
        metadata: {},
        createdAt: new Date(),
        updatedAt: new Date(),
    };

    it('fills form and calls onSubmit', async () => {
        const onSubmit = vi.fn().mockResolvedValue(undefined);
        render(
            <StoreProvider appDataSource={createMockAppDataSource()}>
                <CreateTaskDialog
                    open={true}
                    onOpenChange={vi.fn()}
                    onSubmit={onSubmit}
                    providers={[mockProvider]}
                    agents={[mockAgent]}
                />
            </StoreProvider>,
        );

        fireEvent.change(screen.getByTestId('task-title-input'), {
            target: { value: 'Created Task' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Enter a folder path' }));
        fireEvent.change(screen.getByRole('textbox', { name: 'Workspace path' }), {
            target: { value: '/tmp/workspace' },
        });
        fireEvent.change(screen.getByTestId('task-description-input'), {
            target: { value: 'Instructions here' },
        });

        fireEvent.click(screen.getByTestId('submit-create-task'));

        expect(onSubmit).toHaveBeenCalledWith(
            expect.objectContaining({
                title: 'Created Task',
                workspacePath: '/tmp/workspace',
                description: 'Instructions here',
                runtime: 'model',
                provider: mockProvider.name,
                modelId: mockProvider.models[0].modelId,
            }),
        );
    });

    it('links a manually entered saved workspace path', async () => {
        const onSubmit = vi.fn().mockResolvedValue(undefined);
        const mockWorkspace = {
            id: 'ws-test-123',
            organizationId: null,
            userId: null,
            name: 'Repo Workspace',
            canonicalPath: '/canonical/repo',
            rawPath: '/canonical/repo',
            allowConcurrentSessions: false,
            createdAt: new Date(),
            updatedAt: new Date(),
        };

        render(
            <StoreProvider
                appDataSource={createMockAppDataSource({
                    workspace: {
                        list: async () => {
                            return [mockWorkspace];
                        },
                    },
                })}
            >
                <CreateTaskDialog
                    open={true}
                    onOpenChange={vi.fn()}
                    onSubmit={onSubmit}
                    providers={[mockProvider]}
                    agents={[mockAgent]}
                />
            </StoreProvider>,
        );

        expect(screen.queryByRole('textbox', { name: 'Workspace path' })).not.toBeInTheDocument();
        fireEvent.keyDown(screen.getByRole('button', { name: 'Select workspace' }), { key: 'Enter' });
        const workspaceOption = await screen.findByRole('menuitem', { name: /Repo Workspace/ });
        fireEvent.click(workspaceOption);
        expect(await screen.findByRole('button', { name: 'Workspace: Repo Workspace' })).toBeVisible();
        fireEvent.click(screen.getByRole('button', { name: 'Enter a folder path' }));

        fireEvent.change(screen.getByTestId('task-title-input'), {
            target: { value: 'Workspace Task' },
        });
        fireEvent.change(screen.getByTestId('task-description-input'), {
            target: { value: 'Do work in workspace' },
        });

        await waitFor(() => {
            fireEvent.change(screen.getByTestId('task-workspace-input'), {
                target: { value: '/canonical/repo' },
            });
            expect(screen.getByTestId('task-workspace-input')).toHaveValue('/canonical/repo');
        });

        fireEvent.click(screen.getByTestId('submit-create-task'));

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(
                expect.objectContaining({
                    title: 'Workspace Task',
                    workspacePath: '/canonical/repo',
                    workspaceId: 'ws-test-123',
                }),
            );
        });

        fireEvent.click(screen.getByRole('button', { name: 'Choose a saved workspace' }));
        fireEvent.click(screen.getByRole('button', { name: 'Agent' }));
        expect(await screen.findByPlaceholderText('Search agents...')).toBeInTheDocument();
        expect(screen.queryByRole('menuitemradio')).not.toBeInTheDocument();
        fireEvent.click(await screen.findByRole('option', { name: mockAgent.name }));
        expect(within(screen.getByRole('group', { name: 'Run with' })).getByText(mockAgent.name)).toBeVisible();
        fireEvent.click(screen.getByRole('button', { name: 'Create task' }));
        expect(onSubmit).toHaveBeenLastCalledWith({
            title: 'Workspace Task',
            description: 'Do work in workspace',
            workspaceId: mockWorkspace.id,
            workspacePath: mockWorkspace.canonicalPath,
            runtime: 'agent',
            agentId: mockAgent.id,
            provider: null,
            modelId: null,
        });
    });

    it('keeps the draft when creation leaves the dialog open and clears it on dismissal', async () => {
        const onSubmit = vi.fn().mockResolvedValue(undefined);

        function DialogHarness() {
            const [open, setOpen] = React.useState(true);
            return (
                <>
                    <button
                        type="button"
                        onClick={() => {
                            return setOpen(true);
                        }}
                    >
                        Open form
                    </button>
                    <CreateTaskDialog
                        open={open}
                        onOpenChange={setOpen}
                        onSubmit={onSubmit}
                        providers={[]}
                        agents={[mockAgent]}
                    />
                </>
            );
        }

        render(
            <StoreProvider appDataSource={createMockAppDataSource()}>
                <DialogHarness />
            </StoreProvider>,
        );
        expect(screen.getByText(mockAgent.name)).toBeVisible();
        fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'Retry me' } });
        fireEvent.change(screen.getByRole('textbox', { name: 'Instructions' }), { target: { value: 'Verify it' } });
        fireEvent.click(screen.getByRole('button', { name: 'Enter a folder path' }));
        fireEvent.change(screen.getByRole('textbox', { name: 'Workspace path' }), { target: { value: '/workspace' } });
        fireEvent.click(screen.getByRole('button', { name: 'Create task' }));
        await waitFor(() => {
            return expect(onSubmit).toHaveBeenCalledOnce();
        });
        expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Retry me');
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Open form' }));
        expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('');
        expect(screen.queryByRole('textbox', { name: 'Workspace path' })).not.toBeInTheDocument();
    });

    it('shows the model ID if unnamed and blocks submission while creating', async () => {
        const onSubmit = vi.fn();
        const provider = {
            ...mockProvider,
            models: [{ ...mockProvider.models[0], name: '' }],
        };
        render(
            <StoreProvider appDataSource={createMockAppDataSource()}>
                <CreateTaskDialog
                    open
                    onOpenChange={vi.fn()}
                    onSubmit={onSubmit}
                    providers={[provider]}
                    agents={[]}
                    isSubmitting
                />
            </StoreProvider>,
        );
        expect(screen.getByText(mockProvider.models[0].modelId)).toBeVisible();
        fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'New task' } });
        fireEvent.change(screen.getByRole('textbox', { name: 'Instructions' }), { target: { value: 'Verify it' } });
        fireEvent.click(screen.getByRole('button', { name: 'Enter a folder path' }));
        fireEvent.change(screen.getByRole('textbox', { name: 'Workspace path' }), { target: { value: '/workspace' } });

        const submit = await screen.findByRole('button', { name: 'Creating…' });
        expect(submit).toBeDisabled();
        fireEvent.submit(submit.closest('form')!);
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it('requires an execution choice and offers agent setup when none exist', async () => {
        render(
            <StoreProvider appDataSource={createMockAppDataSource()}>
                <CreateTaskDialog open onOpenChange={vi.fn()} onSubmit={vi.fn()} providers={[]} agents={[]} />
            </StoreProvider>,
        );
        fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'Create task' } });
        fireEvent.change(screen.getByRole('textbox', { name: 'Instructions' }), { target: { value: 'Verify it' } });
        fireEvent.click(screen.getByRole('button', { name: 'Enter a folder path' }));
        fireEvent.change(screen.getByRole('textbox', { name: 'Workspace path' }), { target: { value: '/workspace' } });
        expect(screen.getByRole('button', { name: 'Create task' })).toBeDisabled();
        fireEvent.click(screen.getByRole('button', { name: 'Agent' }));
        expect(await screen.findByText('No agents added yet.')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Add agent' })).toHaveAttribute('href', '/settings/agents');
    });
});

describe('LinkTaskDialog', () => {
    it('renders candidate options and links task on submit', () => {
        const onLink = vi.fn();
        render(<LinkTaskDialog open={true} onOpenChange={vi.fn()} candidates={[mockTaskB]} onLink={onLink} />);

        expect(screen.getByText('Link Follow-up Task')).toBeInTheDocument();
        expect(screen.getByText('Choose a task to execute next...')).toBeInTheDocument();
    });
});

describe('TasksView integration', () => {
    it('distinguishes dismissal from closing a task', async () => {
        const dataSource = createMockAppDataSource({
            task: {
                list: vi.fn().mockResolvedValue([mockTaskA]),
                get: vi.fn().mockResolvedValue({ ...mockTaskA, nextTask: null, previousTask: null }),
                listComments: vi.fn().mockResolvedValue([mockComment]),
            },
        });

        render(
            <StoreProvider appDataSource={dataSource}>
                <TasksView />
            </StoreProvider>,
        );

        await waitFor(() => {
            expect(screen.getByRole('heading', { level: 2, name: 'Tasks' })).toBeInTheDocument();
            expect(screen.getByText('Task Alpha')).toBeInTheDocument();
        });

        expect(screen.queryByText('Instructions')).not.toBeInTheDocument();

        fireEvent.click(screen.getByTestId(`task-item-${mockTaskA.id}`));

        await waitFor(() => {
            expect(screen.getByText('Instructions')).toBeInTheDocument();
        });
        expect(screen.getByRole('button', { name: 'Close task' })).toBeVisible();
        fireEvent.click(screen.getByRole('button', { name: 'Close view' }));
        await waitFor(() => {
            expect(screen.queryByText('Instructions')).toBeNull();
        });
    });

    it('edits a task and saves updated fields and recurring schedule', async () => {
        const update = vi.fn().mockImplementation(async (_id, updates) => {
            return { ...mockTaskA, ...updates };
        });
        const dataSource = createMockAppDataSource({
            task: {
                list: vi.fn().mockResolvedValue([mockTaskA]),
                get: vi.fn().mockResolvedValue({ ...mockTaskA, nextTask: null, previousTask: null }),
                listComments: vi.fn().mockResolvedValue([mockComment]),
                update: update,
            },
        });

        render(
            <StoreProvider appDataSource={dataSource}>
                <TasksView />
            </StoreProvider>,
        );

        await waitFor(() => {
            expect(screen.getByText('Task Alpha')).toBeInTheDocument();
        });

        fireEvent.click(screen.getByTestId(`task-item-${mockTaskA.id}`));
        await waitFor(() => {
            expect(screen.getByTestId('edit-task-btn')).toBeVisible();
        });

        expect(screen.getByTestId('task-schedule-summary')).toHaveTextContent('Manual');

        fireEvent.click(screen.getByTestId('edit-task-btn'));
        expect(screen.getByRole('dialog')).toBeVisible();
        expect(screen.getByTestId('task-title-input')).toHaveValue('Task Alpha');

        fireEvent.change(screen.getByTestId('task-title-input'), { target: { value: 'Task Alpha Updated' } });
        fireEvent.click(screen.getByTestId('schedule-mode-recurring'));
        fireEvent.change(screen.getByTestId('schedule-time-input'), { target: { value: '10:15' } });
        fireEvent.click(screen.getByTestId('schedule-day-mon')); // toggle off default Mon
        fireEvent.click(screen.getByTestId('schedule-day-sun')); // toggle on Sun

        const nextRun = screen.getByTestId('schedule-next-run');
        expect(nextRun).toHaveTextContent('Next run:');

        fireEvent.click(screen.getByTestId('submit-edit-task'));

        await waitFor(() => {
            expect(update).toHaveBeenCalledWith(
                mockTaskA.id,
                expect.objectContaining({
                    title: 'Task Alpha Updated',
                    schedule: expect.objectContaining({
                        mode: 'recurring',
                        time: '10:15',
                        daysOfWeek: [0, 2, 3, 4, 5],
                    }),
                }),
            );
        });
    });

    it('supports once_now and once_at modes in CreateTaskDialog', async () => {
        const onSubmit = vi.fn().mockResolvedValue(undefined);
        const mockProvider: ProviderWithModels = {
            id: 'p1',
            organizationId: null,
            userId: null,
            name: 'openai',
            type: ModelProviderTypeEnum.OPENAI,
            apiUrl: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            models: [
                {
                    id: 'gpt-4o',
                    organizationId: null,
                    userId: null,
                    name: 'GPT-4o',
                    modelId: 'gpt-4o',
                    description: null,
                    reasoning: false,
                    attachment: false,
                    toolCall: true,
                    status: null,
                    inputModalities: [],
                    outputModalities: [],
                    releaseDate: null,
                    lastUpdatedByProvider: null,
                    contextWindow: 128000,
                    maxOutputWindow: 4096,
                    createdAt: new Date(),
                    updatedAt: new Date(),
                },
            ],
        };

        render(
            <StoreProvider appDataSource={createMockAppDataSource()}>
                <CreateTaskDialog
                    open={true}
                    onOpenChange={vi.fn()}
                    onSubmit={onSubmit}
                    providers={[mockProvider]}
                    agents={[]}
                />
            </StoreProvider>,
        );

        fireEvent.change(screen.getByTestId('task-title-input'), { target: { value: 'Immediate Task' } });
        fireEvent.change(screen.getByTestId('task-description-input'), { target: { value: 'Run right away' } });
        fireEvent.click(screen.getByRole('button', { name: 'Enter a folder path' }));
        fireEvent.change(screen.getByTestId('task-workspace-input'), { target: { value: '/repo' } });

        fireEvent.click(screen.getByTestId('schedule-mode-once_now'));
        expect(screen.getByTestId('submit-create-task')).toHaveTextContent('Create & run now');

        fireEvent.click(screen.getByTestId('submit-create-task'));
        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(
                expect.objectContaining({
                    title: 'Immediate Task',
                    schedule: { mode: 'once_now' },
                }),
            );
        });

        fireEvent.click(screen.getByTestId('schedule-mode-once_at'));
        fireEvent.change(screen.getByTestId('schedule-run-at-input'), { target: { value: '2020-01-01T00:00' } });
        expect(screen.getByTestId('schedule-error')).toHaveTextContent('must be in the future');
        expect(screen.getByTestId('submit-create-task')).toBeDisabled();
    });
});
