/** Generated TaskApi transport surface. The controller owns validation and execution. */
import type {
    Task,
    TaskWithLinks,
    TaskListFilter,
    TaskCreateInput,
    TaskUpdateInput,
    TaskComment,
    TaskCommentInput,
} from 'core/dto';

export interface TaskApi {
    /** Save a reviewed sequence without granting the tool execution access. */
    createPlan(steps: TaskCreateInput[]): Promise<Task[]>;
    /** Resolve only a server-held proposal, never a client-provided patch. */
    confirmReview(requestId: string): Promise<Task>;
    /** Provide filterable tasks list for the left panel in the tasks dashboard. */
    list(filter?: TaskListFilter): Promise<Task[]>;
    /** Retrieve detailed task attributes along with forward and reverse pipeline links. */
    get(id: string): Promise<TaskWithLinks | undefined>;
    /** Persist a new task record with user-provided instructions and workspace directory. */
    create(input: TaskCreateInput): Promise<Task>;
    /** Modify task details, workspace location, or model assignments with in-progress protection. */
    update(id: string, updates: TaskUpdateInput): Promise<Task>;
    /** Soft-close a task according to the permanent retention policy without hard deleting. */
    close(id: string): Promise<Task>;
    /** Allow user intervention to manually set or reset task status. */
    overrideStatus(id: string, status: Task['status']): Promise<Task>;
    /** Connect source task to target task sequentially with cycle prevention. */
    link(sourceTaskId: string, targetTaskId: string): Promise<void>;
    /** Sever the downstream link pointer from a task. */
    unlink(sourceTaskId: string): Promise<void>;
    /** Trigger non-blocking asynchronous execution using AI SDK or ACP coding agent. */
    execute(taskId: string): Promise<Task>;
    /** Allocate a transient reader for a running local task. */
    openOutput(taskId: string): Promise<string | null>;
    /** Drain or close one task-scoped reader for the renderer. */
    readOutput(taskId: string, readerId: string, close: boolean): Promise<string | null>;
    /** Cancel an actively running task and immediately release its workspace lock. */
    cancel(taskId: string): Promise<void>;
    /** Retrieve the chronological comments and outcome summaries for a task. */
    listComments(taskId: string): Promise<TaskComment[]>;
    /** Append human notes or instructions to the task audit trail with secret scrubbing. */
    createComment(taskId: string, input: TaskCommentInput): Promise<TaskComment>;
}
