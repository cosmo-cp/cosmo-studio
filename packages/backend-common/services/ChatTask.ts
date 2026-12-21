import { createHash } from 'node:crypto';
import { managementTools } from './TaskManagement';
import { z } from 'zod';

const step = z.strictObject({
    title: z.string().trim().min(1).max(240),
    description: z.string().trim().min(1).max(16000),
    acceptanceCriteria: z.array(z.string().trim().min(1).max(500)).max(25).optional(),
});
export const taskInput = step.extend({ followUps: z.array(step).max(9).optional() });

// Bind each child to its position across retries of the same user turn.
function childId(parent: string, index: number) {
    const bytes = createHash('sha256')
        .update(parent + ':task:' + index)
        .digest();
    bytes[6] = (bytes[6] & 15) | 128;
    bytes[8] = (bytes[8] & 63) | 128;
    return bytes
        .subarray(0, 16)
        .toString('hex')
        .replace(/^(.{8})(.{4})(.{4})(.{4})(.+)$/, '$1-$2-$3-$4-$5');
}

// Keep acceptance criteria with the instructions that reach the assigned runtime.
function describeStep({ title, description, acceptanceCriteria }: z.infer<typeof step>, requestId: string) {
    return {
        requestId: requestId,
        title: title,
        description: acceptanceCriteria?.length
            ? description + '\n\nAcceptance criteria\n- ' + acceptanceCriteria.join('\n- ')
            : description,
    };
}
export const taskInstructions =
    'Only when explicitly asked to create or delegate tasks, draft the first task and include remaining dependent steps in followUps in execution order in the same call (10 total maximum). Omit secrets. The user must review and save it. Never execute it.';
export type DraftHandler = (input: unknown, name?: string) => string | Promise<string>;

// Share one proposal per turn across retries and both tool transports.
export function taskProposal(requestId: string) {
    let draft: (ReturnType<typeof describeStep> & { followUps?: ReturnType<typeof describeStep>[] }) | undefined;
    return {
        get draft() {
            return draft;
        },
        execute: function (input: unknown) {
            const first = taskInput.parse(input);
            draft ??= {
                ...describeStep(first, requestId),
                ...(first.followUps?.length && {
                    followUps: first.followUps.map((item, i) => {
                        return describeStep(item, childId(requestId, i));
                    }),
                }),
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
