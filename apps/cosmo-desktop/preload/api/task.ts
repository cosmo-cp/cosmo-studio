/** Generated TaskApi transport surface. The controller owns validation and execution. */
import { ipcRenderer } from 'electron';
import type { Task, TaskListFilter, TaskCreateInput, TaskUpdateInput, TaskCommentInput } from 'core/dto';
import type { TaskApi } from 'contracts/contracts/task';

export const taskApi: TaskApi = {
    /** Save a reviewed sequence without granting the tool execution access. */
    createPlan: (steps: TaskCreateInput[]) => {
        return ipcRenderer.invoke('task:createPlan', steps);
    },
    /** Resolve only a server-held proposal, never a client-provided patch. */
    confirmReview: (requestId: string) => {
        return ipcRenderer.invoke('task:confirmReview', requestId);
    },
    /** Provide filterable tasks list for the left panel in the tasks dashboard. */
    list: (filter?: TaskListFilter) => {
        return ipcRenderer.invoke('task:list', filter);
    },
    /** Retrieve detailed task attributes along with forward and reverse pipeline links. */
    get: (id: string) => {
        return ipcRenderer.invoke('task:get', id);
    },
    /** Persist a new task record with user-provided instructions and workspace directory. */
    create: (input: TaskCreateInput) => {
        return ipcRenderer.invoke('task:create', input);
    },
    /** Modify task details, workspace location, or model assignments with in-progress protection. */
    update: (id: string, updates: TaskUpdateInput) => {
        return ipcRenderer.invoke('task:update', id, updates);
    },
    /** Soft-close a task according to the permanent retention policy without hard deleting. */
    close: (id: string) => {
        return ipcRenderer.invoke('task:close', id);
    },
    /** Allow user intervention to manually set or reset task status. */
    overrideStatus: (id: string, status: Task['status']) => {
        return ipcRenderer.invoke('task:overrideStatus', id, status);
    },
    /** Connect source task to target task sequentially with cycle prevention. */
    link: (sourceTaskId: string, targetTaskId: string) => {
        return ipcRenderer.invoke('task:link', sourceTaskId, targetTaskId);
    },
    /** Sever the downstream link pointer from a task. */
    unlink: (sourceTaskId: string) => {
        return ipcRenderer.invoke('task:unlink', sourceTaskId);
    },
    /** Trigger non-blocking asynchronous execution using AI SDK or ACP coding agent. */
    execute: (taskId: string) => {
        return ipcRenderer.invoke('task:execute', taskId);
    },
    /** Allocate a transient reader for a running local task. */
    openOutput: (taskId: string) => {
        return ipcRenderer.invoke('task:openOutput', taskId);
    },
    /** Drain or close one task-scoped reader for the renderer. */
    readOutput: (taskId: string, readerId: string, close: boolean) => {
        return ipcRenderer.invoke('task:readOutput', taskId, readerId, close);
    },
    /** Cancel an actively running task and immediately release its workspace lock. */
    cancel: (taskId: string) => {
        return ipcRenderer.invoke('task:cancel', taskId);
    },
    /** Retrieve the chronological comments and outcome summaries for a task. */
    listComments: (taskId: string) => {
        return ipcRenderer.invoke('task:listComments', taskId);
    },
    /** Append human notes or instructions to the task audit trail with secret scrubbing. */
    createComment: (taskId: string, input: TaskCommentInput) => {
        return ipcRenderer.invoke('task:createComment', taskId, input);
    },
};
