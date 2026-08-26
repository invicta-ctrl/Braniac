import { redactErrorMessage } from '../system/redact.js';

/**
 * Minimal MCP Streamable HTTP client for the local Astral Bridge runtime.
 *
 * Astral's supported external surface is MCP over stdio or authenticated local
 * HTTP. Braniac speaks the HTTP transport directly rather than pulling in the
 * MCP SDK: the read-only slice needs `initialize`, `tools/list`, and
 * `tools/call`, which is a small amount of JSON-RPC. That keeps Braniac's
 * runtime dependency count at zero, per the repository's dependency discipline.
 *
 * This client only ever reads. It never calls a write, staging, commit, push,
 * process, or handoff tool, and it does not import anything from the Astral
 * source tree.
 */

const PROTOCOL_VERSION = '2025-06-18';

export interface AstralClientOptions {
  /** Base URL, e.g. `http://127.0.0.1:8787`. */
  endpoint: string;
  requestTimeoutMs: number;
  /** Bearer token when the runtime requires auth; never logged. */
  token?: string | null;
  /** Injected for tests. */
  fetchImpl?: typeof fetch;
}

export interface AstralHealthz {
  ok: boolean;
  name?: string;
  defaultRoot?: string;
  allowedRoots?: string[];
  toolMode?: string;
  writeMode?: string;
  authEnabled?: boolean;
}

export class AstralRequestError extends Error {
  constructor(
    message: string,
    readonly kind: 'transport' | 'auth' | 'protocol' | 'tool',
  ) {
    super(message);
    this.name = 'AstralRequestError';
  }
}

export class AstralClient {
  private readonly options: AstralClientOptions;
  private readonly fetchImpl: typeof fetch;
  private sessionId: string | null = null;
  private initialized = false;
  private nextId = 1;
  private serverInfo: { name: string; version: string } | null = null;

  constructor(options: AstralClientOptions) {
    this.options = options;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  /** Server identity from the last successful handshake. */
  get identity(): { name: string; version: string } | null {
    return this.serverInfo;
  }

  /** Drop the session so the next call performs a fresh handshake. */
  reset(): void {
    this.sessionId = null;
    this.initialized = false;
    this.serverInfo = null;
  }

  /**
   * Unauthenticated-shaped health probe.
   *
   * Cheap enough to use as the connection heartbeat, and it carries the
   * allowed-root list Braniac uses to discover workspaces.
   */
  async healthz(): Promise<AstralHealthz> {
    const response = await this.send(`${this.options.endpoint}/healthz`, {
      method: 'GET',
      headers: this.authHeaders({ accept: 'application/json' }),
    });

    if (response.status === 401 || response.status === 403) {
      throw new AstralRequestError(
        'Astral rejected the request; set the configured token environment variable',
        'auth',
      );
    }
    if (!response.ok) {
      throw new AstralRequestError(`Astral healthz responded ${response.status}`, 'transport');
    }

    const body = (await response.json()) as Record<string, unknown>;
    return {
      ok: body.ok === true,
      name: typeof body.name === 'string' ? body.name : undefined,
      defaultRoot: typeof body.defaultRoot === 'string' ? body.defaultRoot : undefined,
      allowedRoots: Array.isArray(body.allowedRoots)
        ? body.allowedRoots.filter((root): root is string => typeof root === 'string')
        : undefined,
      toolMode: typeof body.toolMode === 'string' ? body.toolMode : undefined,
      writeMode: typeof body.writeMode === 'string' ? body.writeMode : undefined,
      authEnabled: body.authEnabled === true,
    };
  }

  /** Call a read-only Astral tool and return its structured payload. */
  async callTool<T = Record<string, unknown>>(
    name: string,
    args: Record<string, unknown> = {},
  ): Promise<T> {
    await this.ensureInitialized();
    try {
      return await this.toolCall<T>(name, args);
    } catch (error) {
      // A restarted Astral invalidates the session; re-handshake once.
      if (error instanceof AstralRequestError && error.kind === 'protocol') {
        this.reset();
        await this.ensureInitialized();
        return await this.toolCall<T>(name, args);
      }
      throw error;
    }
  }

  /** Tool names the current Astral mode exposes. */
  async listTools(): Promise<string[]> {
    await this.ensureInitialized();
    const result = await this.rpc<{ tools?: { name?: unknown }[] }>('tools/list', {});
    return (result.tools ?? [])
      .map((tool) => tool.name)
      .filter((name): name is string => typeof name === 'string');
  }

  private async ensureInitialized(): Promise<void> {
    if (this.initialized) return;

    const result = await this.rpc<{
      serverInfo?: { name?: unknown; version?: unknown };
    }>('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'braniac', version: '0.1.0' },
    });

    const info = result.serverInfo;
    this.serverInfo =
      typeof info?.name === 'string' && typeof info.version === 'string'
        ? { name: info.name, version: info.version }
        : null;

    await this.notify('notifications/initialized', {});
    this.initialized = true;
  }

  private async toolCall<T>(name: string, args: Record<string, unknown>): Promise<T> {
    const result = await this.rpc<{
      content?: { type?: string; text?: string }[];
      structuredContent?: unknown;
      isError?: boolean;
    }>('tools/call', { name, arguments: args });

    const payload = this.extractPayload(result);

    // Astral reports tool-level failures inside the payload rather than as a
    // JSON-RPC error, so a successful transport can still carry a refusal.
    if (payload !== null && typeof payload === 'object' && 'error' in payload) {
      const detail = String((payload as { error: unknown }).error);
      throw new AstralRequestError(`${name}: ${redactErrorMessage(detail)}`, 'tool');
    }
    if (result.isError === true) {
      throw new AstralRequestError(`${name} reported an error`, 'tool');
    }
    return payload as T;
  }

  private extractPayload(result: {
    content?: { type?: string; text?: string }[];
    structuredContent?: unknown;
  }): unknown {
    if (result.structuredContent !== undefined && result.structuredContent !== null) {
      return result.structuredContent;
    }
    const text = (result.content ?? []).find((part) => part.type === 'text')?.text;
    if (text === undefined) return null;
    try {
      return JSON.parse(text);
    } catch {
      return { text };
    }
  }

  private async rpc<T>(method: string, params: Record<string, unknown>): Promise<T> {
    const response = await this.send(`${this.options.endpoint}/mcp`, {
      method: 'POST',
      headers: this.authHeaders({
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      }),
      body: JSON.stringify({ jsonrpc: '2.0', id: this.nextId++, method, params }),
    });

    const session = response.headers.get('mcp-session-id');
    if (session !== null && session !== '') this.sessionId = session;

    if (response.status === 401 || response.status === 403) {
      throw new AstralRequestError(
        'Astral rejected the request; set the configured token environment variable',
        'auth',
      );
    }
    if (response.status === 404 || response.status === 400) {
      // A stale or unknown session id shows up here after an Astral restart.
      throw new AstralRequestError(`Astral ${method} responded ${response.status}`, 'protocol');
    }
    if (!response.ok) {
      throw new AstralRequestError(`Astral ${method} responded ${response.status}`, 'transport');
    }

    const body = await response.text();
    const message = this.parseRpcBody(body, response.headers.get('content-type') ?? '', method);
    if (message.error !== undefined) {
      const detail = typeof message.error?.message === 'string' ? message.error.message : method;
      throw new AstralRequestError(`${method}: ${redactErrorMessage(detail)}`, 'protocol');
    }
    return message.result as T;
  }

  /** Streamable HTTP answers either as JSON or as a one-frame SSE response. */
  private parseRpcBody(
    body: string,
    contentType: string,
    method: string,
  ): { result?: unknown; error?: { message?: unknown } } {
    const raw = contentType.includes('text/event-stream')
      ? body
          .split('\n')
          .find((line) => line.startsWith('data: '))
          ?.slice(6)
      : body;

    if (raw === undefined || raw.trim() === '') {
      throw new AstralRequestError(`Astral ${method} returned an empty response`, 'protocol');
    }
    try {
      return JSON.parse(raw) as { result?: unknown; error?: { message?: unknown } };
    } catch {
      throw new AstralRequestError(`Astral ${method} returned unreadable JSON`, 'protocol');
    }
  }

  private async notify(method: string, params: Record<string, unknown>): Promise<void> {
    try {
      await this.send(`${this.options.endpoint}/mcp`, {
        method: 'POST',
        headers: this.authHeaders({
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        }),
        body: JSON.stringify({ jsonrpc: '2.0', method, params }),
      });
    } catch {
      // Notifications carry no reply; a failure here surfaces on the next call.
    }
  }

  private authHeaders(base: Record<string, string>): Record<string, string> {
    const headers = { ...base };
    if (this.options.token !== undefined && this.options.token !== null && this.options.token !== '') {
      headers.authorization = `Bearer ${this.options.token}`;
    }
    if (this.sessionId !== null) headers['mcp-session-id'] = this.sessionId;
    return headers;
  }

  /** Every request is time-bounded so a hung Astral cannot stall the refresh. */
  private async send(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.options.requestTimeoutMs);
    try {
      return await this.fetchImpl(url, { ...init, signal: controller.signal });
    } catch (error) {
      const aborted = controller.signal.aborted;
      throw new AstralRequestError(
        aborted ? 'Astral request timed out' : `Astral is unreachable (${redactErrorMessage(error)})`,
        'transport',
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
