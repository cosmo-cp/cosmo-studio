import type { NewPersona, Persona } from 'core/dto';
import { PersonaService } from 'core/services/PersonaService';
import { CORETYPES } from 'core/types/types';
import { inject, injectable } from 'inversify';
import { z } from 'zod';
import { IpcController, IpcHandler } from '../ipc/Decorators';
import { Controller } from './Controller';

const acpOptionSelectionSchema = z.strictObject({
    id: z.string().min(1),
    value: z.string().min(1),
});

const personaFields = z.strictObject({
    name: z.string().trim().min(1),
    details: z.string().optional(),
    systemPrompt: z.string().trim().min(1),
    modelIdentifier: z
        .string()
        .trim()
        .regex(/^[^:]+:.+$/),
    reasoningEffort: z.enum(['low', 'medium', 'high']).nullable().optional(),
    agentModel: acpOptionSelectionSchema.nullable().optional(),
    agentThoughtLevel: acpOptionSelectionSchema.nullable().optional(),
    description: z.string().nullable().optional(),
    avatarUrl: z.string().nullable().optional(),
    skills: z.array(z.string()).optional(),
    toolAccessMode: z.enum(['all', 'custom', 'none']).optional(),
    allowedMcpServers: z.array(z.string()).optional(),
    allowedTools: z.array(z.string()).optional(),
});
const newPersonaSchema = personaFields;
const personaUpdateSchema = personaFields.partial();

@injectable()
@IpcController('persona')
export class PersonaController implements Controller {
    constructor(@inject(CORETYPES.PersonaService) private personaService: PersonaService) {}

    @IpcHandler('getAll', z.tuple([]))
    public async getAll(): Promise<Persona[]> {
        return this.personaService.getAll();
    }

    @IpcHandler('getById', z.tuple([z.string().min(1)]))
    public async getById(id: string): Promise<Persona | undefined> {
        return this.personaService.getById(id);
    }

    @IpcHandler('getByName', z.tuple([z.string().min(1)]))
    public async getByName(name: string): Promise<Persona | undefined> {
        return this.personaService.getByName(name);
    }

    @IpcHandler('create', z.tuple([newPersonaSchema]))
    public async create(newPersona: NewPersona): Promise<Persona> {
        return this.personaService.create(newPersona);
    }

    @IpcHandler('update', z.tuple([z.string().min(1), personaUpdateSchema]))
    public async update(id: string, updates: Partial<NewPersona>): Promise<Persona> {
        return this.personaService.update(id, updates);
    }

    @IpcHandler('delete', z.tuple([z.string().min(1)]))
    public async delete(id: string): Promise<void> {
        return this.personaService.delete(id);
    }
}
