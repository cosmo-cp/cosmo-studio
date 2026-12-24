/** Defines the shared task completion verdict contract for model and ACP runtimes. */
import { z } from 'zod';

export const TASK_COMPLETION_TOOL_NAME = 'completeTask';
export const TASK_COMPLETION_SERVER_NAME = 'cosmo_task_completion';
export const TASK_COMPLETION_SERVER_ID = 'cosmo-task-completion';

export const taskVerdictSchema = z.strictObject({
    status: z.enum(['done', 'failed']).describe('Whether the task was completed successfully or failed.'),
    summary: z
        .string()
        .trim()
        .min(1)
        .describe('Detailed summary of the actions taken, files modified, or failure reason.'),
});

export type TaskVerdict = z.infer<typeof taskVerdictSchema>;
export type TaskCompletionHandler = (input: unknown) => string | Promise<string>;

export const TASK_COMPLETION_TOOL_DESCRIPTION =
    'Signal task completion or failure with a summary of the outcome. Call this only when the task is genuinely resolved or definitively failed.';

export const TASK_COMPLETION_INSTRUCTIONS =
    'Call `completeTask` before finishing to record the outcome. Report status `done` only when the task requirements are fully completed and verified; report `failed` with the reason if blocked, incomplete, waiting for user input or approval, or unsuccessful.';

/** Expose the task completion tool over the session-scoped ACP MCP proxy. */
export function taskCompletionClient(handler: TaskCompletionHandler) {
    return {
        /** Advertise only the completion tool to the active task session. */
        listTools: async function () {
            return {
                tools: [
                    {
                        name: TASK_COMPLETION_TOOL_NAME,
                        description: TASK_COMPLETION_TOOL_DESCRIPTION,
                        inputSchema: z.toJSONSchema(taskVerdictSchema),
                    },
                ],
            };
        },
        /** Validate verdict arguments and forward them to the owning execution. */
        callTool: async function (request: { name: string; arguments?: unknown }) {
            if (request.name !== TASK_COMPLETION_TOOL_NAME) {
                throw new Error('Unknown task completion tool');
            }
            const parsed = taskVerdictSchema.parse(request.arguments);
            return {
                content: [
                    {
                        type: 'text',
                        text: await handler(parsed),
                    },
                ],
            };
        },
    };
}
