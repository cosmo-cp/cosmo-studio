import { managementTools } from './TaskManagement';
import { z } from 'zod';

export const taskInput = z.strictObject({
    title: z.string().trim().min(1).max(240),
    description: z.string().trim().min(1).max(16000),
    acceptanceCriteria: z.array(z.string().trim().min(1).max(500)).max(25).optional(),
});
export const taskInstructions =
    'Only when explicitly asked to create a task, draft one self-contained task from relevant discussion. Omit secrets. The user must review and save it. Never execute it.';
export type DraftHandler = (input: unknown, name?: string) => string | Promise<string>;

// Share one proposal per turn across retries and both tool transports.
export function taskProposal(requestId: string) {
    let draft: { requestId: string; title: string; description: string } | undefined;
    return {
        get draft() {
            return draft;
        },
        execute: function (input: unknown) {
            const { title, description, acceptanceCriteria } = taskInput.parse(input);
            draft ??= {
                requestId: requestId,
                title: title,
                description: acceptanceCriteria?.length
                    ? description + '\n\nAcceptance criteria\n- ' + acceptanceCriteria.join('\n- ')
                    : description,
            };
            return 'Draft ready for user review. Nothing has been saved or started.';
        },
    };
}

// Expose only the review operation on the authenticated session proxy.
export function taskClient(handler: DraftHandler) {
    return {
        listTools: async function () {
            return {
                tools: [
                    { name: 'create_task', description: taskInstructions, inputSchema: z.toJSONSchema(taskInput) },
                    ...Object.entries(managementTools).map(([name, tool]) => {
                        return {
                            name: name,
                            description: tool.description,
                            inputSchema: z.toJSONSchema(tool.inputSchema),
                        };
                    }),
                ],
            };
        },
        callTool: async function (request: { name: string; arguments?: unknown }) {
            if (request.name !== 'create_task' && !Object.hasOwn(managementTools, request.name))
                throw new Error('Unknown task tool');
            return {
                content: [
                    {
                        type: 'text',
                        text: await (request.name === 'create_task'
                            ? handler(request.arguments)
                            : handler(request.arguments, request.name)),
                    },
                ],
            };
        },
    };
}
