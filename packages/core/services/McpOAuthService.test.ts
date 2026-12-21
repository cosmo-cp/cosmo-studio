import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { McpServer } from '../dto';
import type { SecretStore } from '../platform/SecretStore';
import type { McpServerRepository } from '../repositories/McpServerRepository';
import { McpClientManager } from './McpClientManager';
import { McpOAuthService } from './McpOAuthService';
import type { McpServerService } from './McpServerService';

const issuer = 'https://example.com';
const mcpUrl = `${issuer}/mcp`;
const metadataPath = '/.well-known/oauth-protected-resource/mcp';
const realFetch = globalThis.fetch;

describe('native MCP OAuth', () => {
    let manager: McpClientManager;
    let oauth: McpOAuthService;
    let server: McpServer;
    let accessToken: string;
    let requiredScope: string;
    let publicEndpoint: boolean;
    let advertisedResource: string;
    let challenge: string | null;
    let registered: ReturnType<typeof vi.fn<(value: unknown) => void>>;
    let exchange: ReturnType<typeof vi.fn<(value: unknown) => void>>;
    let stored: { binding: string; encryptedGrant: string } | undefined;
    let repository: McpServerRepository;
    let secrets: SecretStore;

    beforeEach(() => {
        accessToken = 'token-one';
        requiredScope = 'tools:read';
        publicEndpoint = false;
        advertisedResource = mcpUrl;
        challenge = null;
        stored = undefined;
        registered = vi.fn();
        exchange = vi.fn();
        server = {
            id: '41079f8b-5c13-44cd-90c5-5fd16a25660c',
            name: 'Example MCP',
            enabled: true,
            transportType: 'http',
            config: { url: mcpUrl },
            toolApprovals: {},
        } as McpServer;
        repository = {
            getOAuthGrant: vi.fn(async () => {
                return stored;
            }),
            saveOAuthGrant: vi.fn(async (_id: string, binding: string, encryptedGrant: string) => {
                stored = { binding: binding, encryptedGrant: encryptedGrant };
            }),
            deleteOAuthGrant: vi.fn(async () => {
                stored = undefined;
            }),
        } as unknown as McpServerRepository;
        // The runtime adapters own encryption. This test verifies which data reaches the adapter.
        secrets = {
            isEncryptionAvailable: () => {
                return true;
            },
            encrypt: (value) => {
                return Buffer.from(value).toString('base64');
            },
            decrypt: (value) => {
                return Buffer.from(value, 'base64').toString();
            },
        };
        oauth = new McpOAuthService(repository, secrets);
        manager = new McpClientManager(
            {
                getById: async () => {
                    return server;
                },
            } as unknown as McpServerService,
            oauth,
        );

        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: string | URL, init?: RequestInit) => {
                const url = new URL(input);
                if (url.hostname === '127.0.0.1') return realFetch(input, init);
                if (url.pathname === metadataPath) {
                    return Response.json({ resource: advertisedResource, authorization_servers: [issuer] });
                }
                if (url.pathname === '/.well-known/oauth-authorization-server') {
                    return Response.json({
                        issuer: issuer,
                        authorization_endpoint: `${issuer}/authorize`,
                        token_endpoint: `${issuer}/token`,
                        registration_endpoint: `${issuer}/register`,
                        response_types_supported: ['code'],
                        code_challenge_methods_supported: ['S256'],
                        token_endpoint_auth_methods_supported: ['none'],
                        authorization_response_iss_parameter_supported: true,
                    });
                }
                if (url.pathname === '/register') {
                    const metadata = JSON.parse(String(init?.body));
                    registered(metadata);
                    return Response.json({ ...metadata, client_id: 'generated-client' });
                }
                if (url.pathname === '/token') {
                    const form = new URLSearchParams(String(init?.body));
                    exchange(form);
                    if (form.get('grant_type') === 'authorization_code') {
                        const verifier = form.get('code_verifier') ?? '';
                        expect(createHash('sha256').update(verifier).digest('base64url')).toBe(challenge);
                        expect(form.get('resource')).toBe(mcpUrl);
                        expect(form.get('code')).toBe('example-code');
                    } else {
                        expect(form.get('grant_type')).toBe('refresh_token');
                        expect(form.get('refresh_token')).toBe('refresh-example');
                    }
                    return Response.json({
                        access_token: accessToken,
                        token_type: 'Bearer',
                        refresh_token: 'refresh-example',
                    });
                }
                if (url.href !== mcpUrl) return new Response(null, { status: 404 });
                if (init?.method !== 'POST') return new Response(null, { status: 405 });

                const request = JSON.parse(String(init.body));
                const authorization = new Headers(init.headers).get('authorization');
                const metadata = `resource_metadata="${issuer}${metadataPath}", scope="${requiredScope}"`;
                if (!publicEndpoint && authorization !== `Bearer ${accessToken}`) {
                    return new Response(null, { status: 401, headers: { 'WWW-Authenticate': `Bearer ${metadata}` } });
                }
                if (request.method === 'tools/list' && requiredScope === 'tools:write') {
                    return new Response(null, {
                        status: 403,
                        headers: { 'WWW-Authenticate': `Bearer ${metadata}, error="insufficient_scope"` },
                    });
                }

                if (request.method === 'initialize') {
                    return Response.json({
                        jsonrpc: '2.0',
                        id: request.id,
                        result: {
                            protocolVersion: '2025-11-25',
                            capabilities: { tools: {} },
                            serverInfo: { name: 'Example', version: '1' },
                        },
                    });
                }
                if (request.method === 'tools/list') {
                    return Response.json({
                        jsonrpc: '2.0',
                        id: request.id,
                        result: { tools: [{ name: 'example', inputSchema: { type: 'object' } }] },
                    });
                }
                if (request.method === 'server/discover') {
                    return Response.json({
                        jsonrpc: '2.0',
                        id: request.id,
                        error: { code: -32601, message: 'Unknown method' },
                    });
                }
                return new Response(null, { status: 202 });
            }),
        );
    });

    afterEach(() => {
        oauth.cancel(server.id);
        manager.clearAll();
        vi.unstubAllGlobals();
    });

    // Simulate the browser returning the server's OAuth result to the real loopback listener.
    async function callback(authorization: URL, params: Record<string, string>) {
        const url = new URL(authorization.searchParams.get('redirect_uri') ?? '');
        url.search = new URLSearchParams({
            state: authorization.searchParams.get('state') ?? '',
            ...params,
        }).toString();
        return realFetch(url);
    }

    it('signs in with discovery and PKCE, rotates saved credentials, and signs out', async () => {
        await expect(manager.createClient(server.id)).rejects.toThrow('MCP sign-in is required');
        expect(manager.getConnectionStatus(server.id).state).toBe('sign-in-required');
        expect(registered).not.toHaveBeenCalled();

        const authorization = new URL(await manager.startOAuth(server.id));
        expect(authorization.origin).toBe(issuer);
        expect(authorization.searchParams.get('client_id')).toBe('generated-client');
        expect(authorization.searchParams.get('scope')).toBe('tools:read');
        expect(authorization.searchParams.get('code_challenge_method')).toBe('S256');
        expect(manager.getConnectionStatus(server.id).state).toBe('signing-in');
        challenge = authorization.searchParams.get('code_challenge');

        const invalid = await callback(authorization, { state: 'wrong', code: 'example-code' });
        expect(invalid.status).toBe(400);
        expect((await callback(authorization, { code: 'example-code' })).status).toBe(400);
        expect((await callback(authorization, { code: 'example-code', iss: 'https://other.example' })).status).toBe(
            400,
        );
        expect(exchange).not.toHaveBeenCalled();

        const approved = await callback(authorization, { code: 'example-code', iss: issuer });
        expect(approved.status).toBe(200);
        expect(approved.headers.get('cache-control')).toBe('no-store');
        await vi.waitFor(() => {
            return expect(manager.getConnectionStatus(server.id)).toMatchObject({ state: 'connected', signedIn: true });
        });
        await expect(manager.getToolsForServer(server.id)).resolves.toEqual([
            expect.objectContaining({ name: 'example' }),
        ]);
        expect(stored?.encryptedGrant).not.toContain(accessToken);

        accessToken = 'token-two';
        const restored = new McpClientManager(
            {
                getById: async () => {
                    return server;
                },
            } as unknown as McpServerService,
            new McpOAuthService(repository, secrets),
        );
        try {
            await restored.createClient(server.id);
            expect(restored.getConnectionStatus(server.id)).toMatchObject({ state: 'connected', signedIn: true });
            expect(exchange).toHaveBeenCalledTimes(2);
            await restored.signOutOAuth(server.id);
            expect(stored).toBeUndefined();
            expect(restored.getConnectionStatus(server.id)).toMatchObject({
                state: 'sign-in-required',
                signedIn: false,
            });
        } finally {
            restored.clearAll();
        }
    });

    it('uses a configured public client ID and handles denied consent', async () => {
        server.config = { url: mcpUrl, oauth: { clientId: 'known-public-client' } };
        await expect(manager.createClient(server.id)).rejects.toThrow('MCP sign-in is required');
        const authorization = new URL(await manager.startOAuth(server.id));
        expect(authorization.searchParams.get('client_id')).toBe('known-public-client');
        expect(registered).not.toHaveBeenCalled();

        const denied = await callback(authorization, { error: 'access_denied', iss: issuer });
        expect(denied.status).toBe(400);
        expect(manager.getConnectionStatus(server.id)).toMatchObject({
            state: 'sign-in-required',
            message: 'Sign-in was declined.',
        });
        expect(exchange).not.toHaveBeenCalled();
        expect(stored).toBeUndefined();
    });

    it('requests additional scopes after sign-in and lets the user cancel', async () => {
        await expect(manager.createClient(server.id)).rejects.toThrow('MCP sign-in is required');
        const authorization = new URL(await manager.startOAuth(server.id));
        challenge = authorization.searchParams.get('code_challenge');
        const approved = await callback(authorization, { code: 'example-code', iss: issuer });
        expect(approved.status, await approved.text()).toBe(200);
        await vi.waitFor(() => {
            return expect(manager.getConnectionStatus(server.id).state).toBe('connected');
        });

        requiredScope = 'tools:write';
        await expect(manager.getToolsForServer(server.id)).resolves.toEqual([]);
        expect(manager.getConnectionStatus(server.id).state).toBe('sign-in-required');
        const stepUp = new URL(await manager.startOAuth(server.id));
        expect(stepUp.searchParams.get('scope')).toBe('tools:read tools:write');
        expect(registered).toHaveBeenCalledTimes(1);

        manager.cancelOAuth(server.id);
        expect(manager.getConnectionStatus(server.id).state).toBe('sign-in-required');
        expect(exchange).toHaveBeenCalledTimes(1);
    });

    it('keeps a case-insensitive static Authorization header in control', async () => {
        server.config = { url: mcpUrl, headers: { authorization: `Bearer ${accessToken}` } };
        await manager.createClient(server.id);
        await expect(manager.getToolsForServer(server.id)).resolves.toHaveLength(1);
        expect(manager.getConnectionStatus(server.id)).toMatchObject({ state: 'connected', signedIn: false });
        await expect(manager.startOAuth(server.id)).rejects.toThrow('Reconnect');
        expect(repository.getOAuthGrant).not.toHaveBeenCalled();
    });

    it('connects to a public endpoint using the URL alone without starting OAuth', async () => {
        publicEndpoint = true;
        await manager.createClient(server.id);
        await expect(manager.getToolsForServer(server.id)).resolves.toHaveLength(1);
        expect(manager.getConnectionStatus(server.id)).toEqual({ state: 'connected', signedIn: false });
        expect(registered).not.toHaveBeenCalled();
        expect(exchange).not.toHaveBeenCalled();
    });

    it('rejects an authorization request for a different resource', async () => {
        advertisedResource = 'https://other.example/mcp';
        await expect(manager.createClient(server.id)).rejects.toThrow('MCP sign-in is required');
        await expect(manager.startOAuth(server.id)).rejects.toThrow('OAuth discovery or client registration failed');
        expect(manager.getConnectionStatus(server.id).state).toBe('sign-in-required');
        expect(registered).not.toHaveBeenCalled();
        expect(exchange).not.toHaveBeenCalled();
    });

    it('rejects a callback when the server endpoint changed while consent was pending', async () => {
        await expect(manager.createClient(server.id)).rejects.toThrow('MCP sign-in is required');
        const authorization = new URL(await manager.startOAuth(server.id));
        server.config = { url: 'https://other.example/mcp' };

        const result = await callback(authorization, { code: 'example-code', iss: issuer });
        expect(result.status).toBe(400);
        expect(exchange).not.toHaveBeenCalled();
        expect(stored).toBeUndefined();
    });
});
