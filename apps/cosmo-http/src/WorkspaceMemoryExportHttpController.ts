import { Body, Controller, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { TYPES } from 'backend-common/types';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { httpContainer } from './http-container';
import { HttpWorkspaceMemoryExportSink } from './services/HttpWorkspaceMemoryExportSink';
import { isAllowedMemoryHttpRequest, resolveHttpCallerId } from './services/memoryHttpSecurity';

const redeemSchema = z.strictObject({
    downloadToken: z.string().min(1).max(128),
});

@Controller('api/workspace-memory/export')
export class WorkspaceMemoryExportHttpController {
    private readonly exportSink = httpContainer.get<HttpWorkspaceMemoryExportSink>(TYPES.WorkspaceMemoryExportSink);

    /**
     * Redeems a single-use export download token via same-origin POST with attachment and no-store headers.
     */
    @Post('redeem')
    public redeem(@Body() body: unknown, @Req() request: Request, @Res() response: Response): void {
        if (!isAllowedMemoryHttpRequest(request)) {
            response.status(HttpStatus.FORBIDDEN).json({ error: 'Cross-origin export redemption rejected.' });
            return;
        }
        const parsed = redeemSchema.safeParse(body);
        if (!parsed.success) {
            response.status(HttpStatus.BAD_REQUEST).json({ error: 'Invalid export token payload.' });
            return;
        }

        const callerId = resolveHttpCallerId(request);
        const pending = this.exportSink.redeem(parsed.data.downloadToken, callerId);
        if (!pending) {
            response.status(HttpStatus.NOT_FOUND).json({ error: 'Export download token is expired or unavailable.' });
            return;
        }

        response.setHeader('Content-Type', 'text/markdown; charset=utf-8');
        response.setHeader('Content-Disposition', `attachment; filename="${pending.filename.replace(/"/g, '')}"`);
        response.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
        response.setHeader('Pragma', 'no-cache');
        response.setHeader('X-Content-Type-Options', 'nosniff');
        response.status(HttpStatus.OK).send(pending.content);
    }
}
