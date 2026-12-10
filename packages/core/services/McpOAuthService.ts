import { randomBytes } from 'node:crypto';
import { createServer, type ServerResponse } from 'node:http';
import {
    auth,
    type OAuthAuthorizationServerInformation,
    type OAuthClientInformation,
    type OAuthClientProvider,
    type OAuthTokens,
} from '@ai-sdk/mcp';
import { inject, injectable } from 'inversify';
import type { SecretStore } from '../platform/SecretStore';
import { McpServerRepository } from '../repositories/McpServerRepository';
import { CORETYPES } from '../types/types';
import type { McpOAuthChallenge, McpOAuthTarget } from './mcp-oauth-http';

const callbackHost = '127.0.0.1:47321';
const callbackPath = '/mcp/oauth/callback';
const redirectUrl = `http://${callbackHost}${callbackPath}`;
const signInTimeout = 5 * 60 * 1000;
const requestTimeout = 10_000;

interface Grant {
    client?: OAuthClientInformation;
    authority?: OAuthAuthorizationServerInformation;
    tokens?: OAuthTokens;
    registered?: boolean;
}

interface SignInOptions {
    serverId: string;
    target: McpOAuthTarget;
    challenge: McpOAuthChallenge;
    isCurrent(): Promise<boolean>;
    beforeSave(): void;
    onComplete(error?: string): Promise<void>;
}

// Scope browser sign-in state to a single backend and persist only the resulting grant.
@injectable()
export class McpOAuthService {
    private pending?: { serverId: string; abort: AbortController };
    private readonly temporaryGrants = new Map<string, { binding: string; grant: Grant }>();

    constructor(
        @inject(CORETYPES.McpServerRepository) private readonly repository: McpServerRepository,
        @inject(CORETYPES.SecretStore) private readonly secrets: SecretStore,
    ) {}

    // Restore credentials only for the same resource and client configuration.
    private async readGrant(serverId: string, binding: string): Promise<Grant | undefined> {
        const temporary = this.temporaryGrants.get(serverId);
        if (temporary?.binding === binding) return temporary.grant;

        const stored = await this.repository.getOAuthGrant(serverId);
        if (!stored || stored.binding !== binding) return;
        try {
            return JSON.parse(this.secrets.decrypt(stored.encryptedGrant)) as Grant;
        } catch {
            return;
        }
    }

    // Keep grants in memory on hosts without real encryption.
    private async saveGrant(serverId: string, binding: string, grant: Grant): Promise<() => Promise<void>> {
        if (!this.secrets.isEncryptionAvailable()) {
            const entry = { binding: binding, grant: grant };
            this.temporaryGrants.set(serverId, entry);
            return async () => {
                if (this.temporaryGrants.get(serverId) === entry) this.temporaryGrants.delete(serverId);
            };
        }
        const encrypted = this.secrets.encrypt(JSON.stringify(grant));
        await this.repository.saveOAuthGrant(serverId, binding, encrypted);
        return () => {
            return this.repository.deleteOAuthGrant(serverId, encrypted);
        };
    }

    // Invalidate grants when the configured resource or client identity changes.
    public async reconcile(serverId: string, binding?: string): Promise<void> {
        if (this.temporaryGrants.get(serverId)?.binding !== binding) this.temporaryGrants.delete(serverId);
        const stored = await this.repository.getOAuthGrant(serverId);
        if (stored && stored.binding !== binding)
            await this.repository.deleteOAuthGrant(serverId, stored.encryptedGrant);
    }

    // Stop pending browser work before changing the connection or clearing its grant.
    public cancel(serverId: string): void {
        if (this.pending?.serverId === serverId) this.pending.abort.abort();
    }

    // Forget local OAuth credentials while leaving transport configuration available.
    public async forget(serverId: string): Promise<void> {
        this.cancel(serverId);
        this.temporaryGrants.delete(serverId);
        await this.repository.deleteOAuthGrant(serverId);
    }

    // Supply saved tokens and persist rotation during normal connections.
    public async restore(serverId: string, target: McpOAuthTarget, signal: AbortSignal) {
        const saved = await this.readGrant(serverId, target.binding);
        if (!saved?.tokens || signal.aborted) return;

        const current = { ...saved };
        return this.makeProvider(current, {
            signal: signal,
            redirect: () => {
                // Only an explicit sign-in may open a browser or wait for a callback.
                throw new Error('MCP sign-in is required.');
            },
            onTokens: async () => {
                if (!signal.aborted) await this.saveGrant(serverId, target.binding, current);
            },
        });
    }

    // Start SDK discovery and reserve a loopback callback before exposing the consent URL.
    public async start(options: SignInOptions): Promise<string> {
        if (this.pending) throw new Error('Finish or cancel the current MCP sign-in first.');
        const abort = new AbortController();
        const { serverId, target, challenge, isCurrent, onComplete } = options;
        this.pending = { serverId: serverId, abort: abort };

        const state = randomBytes(32).toString('base64url');
        const timer = setTimeout(() => {
            abort.abort();
            void onComplete('Sign-in expired. Try again.');
        }, signInTimeout);
        timer.unref();
        const listener = createServer();
        let accepted = false;
        abort.signal.addEventListener(
            'abort',
            () => {
                clearTimeout(timer);
                listener.close();
                if (this.pending?.abort === abort) this.pending = undefined;
            },
            { once: true },
        );

        try {
            const saved = await this.readGrant(serverId, target.binding);
            const grant: Grant = saved
                ? { client: saved.client, authority: saved.authority, registered: saved.registered }
                : {};
            if (target.clientId && !grant.client) grant.client = { client_id: target.clientId };
            const scopes = [
                ...new Set(
                    [saved?.tokens?.scope, challenge.scope].flatMap((scope) => {
                        return scope?.split(' ').filter(Boolean) ?? [];
                    }),
                ),
            ];
            let authUrl: URL | undefined;
            const issuerPolicies = new Map<string, boolean>();
            const provider = this.makeProvider(grant, {
                signal: abort.signal,
                state: state,
                redirect: (url) => {
                    if (!grant.authority?.issuer || !issuerPolicies.has(grant.authority.issuer)) {
                        throw new Error('Verified OAuth server metadata with S256 PKCE is required.');
                    }
                    authUrl = url;
                },
            });
            const sdkOptions = {
                serverUrl: target.url,
                resourceMetadataUrl: challenge.resourceMetadataUrl,
                scope: scopes.join(' ') || undefined,
                fetchFn: this.boundedFetch(abort.signal, issuerPolicies),
            };

            listener.on('request', (request, response) => {
                const url = URL.parse(request.url ?? '/', redirectUrl);
                if (
                    !url ||
                    request.method !== 'GET' ||
                    request.headers.host !== callbackHost ||
                    url.origin !== `http://${callbackHost}` ||
                    url.pathname !== callbackPath
                ) {
                    this.reply(response, 404, 'Page not found.');
                    return;
                }

                const code = url.searchParams.get('code');
                const denied = url.searchParams.has('error');
                const issuer = url.searchParams.get('iss');
                const expectedIssuer = grant.authority?.issuer;
                const issuerRequired = expectedIssuer ? issuerPolicies.get(expectedIssuer) : false;
                if (
                    accepted ||
                    !authUrl ||
                    abort.signal.aborted ||
                    url.searchParams.getAll('state').length !== 1 ||
                    url.searchParams.get('state') !== state ||
                    (!denied && (!code || url.searchParams.getAll('code').length !== 1)) ||
                    url.searchParams.getAll('iss').length > 1 ||
                    (issuer === null ? issuerRequired : issuer !== expectedIssuer)
                ) {
                    this.reply(response, 400, 'Invalid or expired sign-in request.');
                    return;
                }

                accepted = true;
                void (async () => {
                    let message: string | undefined;
                    try {
                        if (denied) throw new Error('Consent denied');
                        if (!(await isCurrent())) throw new Error('Server changed');
                        const result = await auth(provider, {
                            ...sdkOptions,
                            authorizationCode: code ?? undefined,
                            callbackState: state,
                            callbackIssuer: issuer ?? undefined,
                        });
                        abort.signal.throwIfAborted();
                        if (result !== 'AUTHORIZED' || !grant.tokens || !(await isCurrent()))
                            throw new Error('Server changed');
                        abort.signal.throwIfAborted();
                        grant.tokens.scope ??= authUrl?.searchParams.get('scope') ?? undefined;
                        options.beforeSave();
                        const retract = await this.saveGrant(serverId, target.binding, grant);
                        if (abort.signal.aborted) await retract();
                    } catch {
                        message = denied ? 'Sign-in was declined.' : 'Sign-in could not be completed. Try again.';
                    }

                    if (abort.signal.aborted) {
                        this.reply(response, 400, 'Sign-in expired or was cancelled.');
                        return;
                    }
                    abort.abort();
                    this.reply(response, message ? 400 : 200, message ?? 'Sign-in complete. Return to Cosmo.');
                    await onComplete(message);
                })().catch((): void => {
                    return undefined;
                });
            });

            abort.signal.throwIfAborted();
            await new Promise<void>((resolve, reject) => {
                listener.once('error', reject);
                listener.listen(47321, '127.0.0.1', () => {
                    listener.removeListener('error', reject);
                    resolve();
                });
            }).catch(() => {
                throw new Error(
                    'Cosmo could not open the MCP sign-in callback on port 47321. Close the app using that port and try again.',
                );
            });
            listener.unref();
            if (abort.signal.aborted) listener.close();
            await auth(provider, sdkOptions).catch(() => {
                throw new Error(
                    'OAuth discovery or client registration failed. Check the server OAuth configuration and try again.',
                );
            });
            if (!authUrl || abort.signal.aborted) throw new Error('The MCP server did not provide a sign-in URL.');
            return authUrl.href;
        } catch (error) {
            abort.abort();
            throw error;
        }
    }

    // Restrict network work initiated by the browser flow to its lifetime.
    private boundedFetch(signal: AbortSignal, issuerPolicies: Map<string, boolean>): typeof fetch {
        return async (input, init) => {
            const response = await fetch(input, {
                ...init,
                signal: AbortSignal.any([
                    signal,
                    AbortSignal.timeout(requestTimeout),
                    ...(init?.signal ? [init.signal] : []),
                ]),
            });
            const url = new URL(input instanceof Request ? input.url : input);
            if (
                response.ok &&
                /\/\.well-known\/(oauth-authorization-server|openid-configuration)(?:\/|$)/.test(url.pathname)
            ) {
                const metadata = await response
                    .clone()
                    .json()
                    .catch((): null => {
                        return null;
                    });
                if (
                    typeof metadata?.issuer === 'string' &&
                    metadata.code_challenge_methods_supported?.includes?.('S256')
                ) {
                    issuerPolicies.set(
                        metadata.issuer,
                        metadata.authorization_response_iss_parameter_supported === true,
                    );
                }
            }
            return response;
        };
    }

    // Keep OAuth response parameters out of the page, logs, and subsequent requests.
    private reply(response: ServerResponse, status: number, message: string): void {
        response.writeHead(status, {
            'Content-Type': 'text/plain; charset=utf-8',
            Connection: 'close',
            'Cache-Control': 'no-store',
            'Referrer-Policy': 'no-referrer',
            'X-Content-Type-Options': 'nosniff',
        });
        response.end(message);
    }

    // Give the SDK only the credentials and state owned by this connection attempt.
    private makeProvider(
        grant: Grant,
        options: {
            state?: string;
            signal: AbortSignal;
            redirect(url: URL): void;
            onTokens?(): Promise<void>;
        },
    ): OAuthClientProvider {
        let verifier: string | undefined;
        return {
            redirectUrl: redirectUrl,
            clientMetadata: {
                client_name: 'Cosmo Studio',
                redirect_uris: [redirectUrl],
                grant_types: ['authorization_code', 'refresh_token'],
                response_types: ['code'],
                token_endpoint_auth_method: 'none',
            },
            tokens: () => {
                return options.signal.aborted ? undefined : grant.tokens;
            },
            saveTokens: async (tokens) => {
                options.signal.throwIfAborted();
                grant.tokens = {
                    ...tokens,
                    refresh_token: tokens.refresh_token ?? grant.tokens?.refresh_token,
                    scope: tokens.scope ?? grant.tokens?.scope,
                };
                await options.onTokens?.();
            },
            clientInformation: () => {
                return grant.client;
            },
            saveClientInformation: (client) => {
                grant.client = client;
                grant.registered = true;
            },
            isClientInformationDynamicallyRegistered: () => {
                return grant.registered ?? false;
            },
            authorizationServerInformation: () => {
                return grant.authority;
            },
            saveAuthorizationServerInformation: (authority) => {
                grant.authority = authority;
            },
            state: () => {
                return options.state ?? randomBytes(32).toString('base64url');
            },
            storedState: () => {
                return options.state;
            },
            saveCodeVerifier: (codeVerifier) => {
                verifier = codeVerifier;
            },
            validateResourceURL: async (serverUrl, advertised) => {
                const endpoint = new URL(serverUrl);
                const resource = advertised ? URL.parse(advertised) : null;
                if (
                    !resource ||
                    resource.origin !== endpoint.origin ||
                    resource.username ||
                    resource.password ||
                    resource.hash ||
                    !`${endpoint.pathname.replace(/\/$/, '')}/`.startsWith(
                        `${resource.pathname.replace(/\/$/, '')}/`,
                    ) ||
                    (resource.search && resource.search !== endpoint.search)
                ) {
                    throw new Error('OAuth protected resource metadata does not match the MCP endpoint.');
                }
                return resource;
            },
            codeVerifier: () => {
                if (!verifier) throw new Error('Missing OAuth code verifier.');
                return verifier;
            },
            invalidateCredentials: async (scope, context) => {
                if (scope === 'all' || scope === 'client') {
                    grant.client = undefined;
                    grant.registered = false;
                }
                if (
                    scope === 'all' ||
                    (scope === 'tokens' && (!context || context.tokens.access_token === grant.tokens?.access_token))
                ) {
                    grant.tokens = undefined;
                    await options.onTokens?.();
                }
                if (scope === 'all' || scope === 'verifier') verifier = undefined;
            },
            redirectToAuthorization: (url) => {
                options.signal.throwIfAborted();
                if (url.protocol !== 'https:' || url.username || url.password) {
                    throw new Error('The OAuth authorization URL must use HTTPS.');
                }
                options.redirect(url);
            },
        };
    }
}
