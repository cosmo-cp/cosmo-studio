import { type AuthContext, LOCAL_DEFAULT_TENANT_ID } from 'core/platform/AuthContext';
import { getCoreLogger } from 'core/platform/CoreLogger';
import type { PowerModeLayoutRepository } from 'core/repositories/PowerModeLayoutRepository';
import {
    powerModeLayoutRequestSchema,
    type PowerModeLayoutRequest,
    type PowerModeLayoutResult,
} from 'core/types/power-mode';
import { CORETYPES } from 'core/types/types';
import { inject, injectable } from 'inversify';
import { z } from 'zod';
import { IpcController, IpcHandler } from '../ipc/Decorators';
import { TYPES } from '../types';
import { Controller } from './Controller';

@injectable()
@IpcController('powerMode')
export class PowerModeController implements Controller {
    // Resolve the profile and database configured by the active runtime.
    constructor(
        @inject(CORETYPES.PowerModeLayoutRepository) private readonly layouts: PowerModeLayoutRepository,
        @inject(CORETYPES.AuthContext) private readonly auth: AuthContext,
        @inject(TYPES.PowerModeLayoutProfile) private readonly profile: string,
    ) {}

    // Load or revision-check a save for the local application's shared layout.
    @IpcHandler('layout', z.tuple([powerModeLayoutRequestSchema]))
    public async layout(request: PowerModeLayoutRequest): Promise<PowerModeLayoutResult> {
        const { userId, organizationId } = this.auth.getCurrentIdentity();
        if (userId !== LOCAL_DEFAULT_TENANT_ID || organizationId !== LOCAL_DEFAULT_TENANT_ID) {
            return { status: 'error' };
        }
        try {
            if (request.action === 'get') {
                return { status: 'loaded', profile: this.profile, stored: await this.layouts.get() };
            }
            const revision = await this.layouts.save(request.layout, request.revision);
            return revision === undefined
                ? { status: 'conflict', stored: await this.layouts.get() }
                : { status: 'saved', revision: revision };
        } catch {
            getCoreLogger().warn('Power Mode layout persistence failed', { action: request.action });
            return { status: 'error' };
        }
    }
}
