import path from 'path';
import { getEnterpriseModules } from '@ee/enterprise-modules';
import { Module } from '@nestjs/common';
import { ServeStaticModule } from '@nestjs/serve-static';
import { ChatHttpController } from './ChatHttpController';
import { HealthController } from './HealthController';
import { RpcController } from './RpcController';
import { WorkflowRunHttpController } from './WorkflowRunHttpController';
import { WorkspaceMemoryExportHttpController } from './WorkspaceMemoryExportHttpController';

const rendererOutDir = path.resolve(__dirname, 'public');

@Module({
    imports: [
        ServeStaticModule.forRoot({
            rootPath: rendererOutDir,
            exclude: ['/api{/*path}'],
        }),
        ...getEnterpriseModules(),
    ],
    controllers: [
        HealthController,
        RpcController,
        ChatHttpController,
        WorkflowRunHttpController,
        WorkspaceMemoryExportHttpController,
    ],
})
export class AppModule {}
