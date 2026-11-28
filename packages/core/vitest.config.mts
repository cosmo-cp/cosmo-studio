import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vitest/config';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const httpEeDir = fs.existsSync(path.resolve(rootDir, './apps/cosmo-http/src/ee'))
    ? path.resolve(rootDir, './apps/cosmo-http/src/ee')
    : path.resolve(rootDir, './apps/cosmo-http/src/ee-stub');

export default defineConfig({
    resolve: {
        alias: [
            { find: '@ee', replacement: httpEeDir },
            {
                find: '@opencode-ai/models/snapshot',
                replacement: path.resolve(rootDir, 'node_modules/@opencode-ai/models/dist/snapshot.js'),
            },
            {
                find: '@opencode-ai/models',
                replacement: path.resolve(rootDir, 'node_modules/@opencode-ai/models/dist/index.js'),
            },
            { find: 'inversify', replacement: path.resolve(rootDir, 'node_modules/inversify/lib/index.js') },
            { find: /^@database\/(.*)$/, replacement: path.resolve(rootDir, 'packages/core/database/$1') },
            { find: /^contracts$/, replacement: path.resolve(rootDir, 'packages/contracts/api.ts') },
            { find: /^contracts\/(.*)$/, replacement: path.resolve(rootDir, 'packages/contracts/$1') },
            { find: /^core\/(.*)$/, replacement: path.resolve(rootDir, 'packages/core/$1') },
            { find: /^backend-common\/(.*)$/, replacement: path.resolve(rootDir, 'packages/backend-common/$1') },
            { find: /^guardrails$/, replacement: path.resolve(rootDir, 'packages/guardrails/index.ts') },
            { find: /^guardrails\/(.*)$/, replacement: path.resolve(rootDir, 'packages/guardrails/$1') },
        ],
    },
    test: {
        include: ['**/*.test.ts'],
        passWithNoTests: true,
        clearMocks: true,
        hookTimeout: 30000,
        environment: 'node',
        coverage: {
            provider: 'v8',
            reporter: ['text', 'lcov'],
            exclude: [
                '**/*.d.ts',
                '**/node_modules/**',
                '**/coverage/**',
                'coverage/**',
                '**/out/**',
                'out/**',
                'apps/cosmo-web/**',
                '**/.next/**',
                '**/.vite/**',
            ],
        },
    },
});
