import type { IncomingMessage, ServerResponse } from 'node:http';

/**
 * Server-sent event hub.
 *
 * Resource rules this implementation enforces, because Braniac is supposed to
 * detect unhealthy runtimes rather than become one:
 *
 * - one heartbeat timer for all clients, created on the first attach and
 *   cleared on the last detach (never one timer per connection);
 * - every client is removed on `close`/`error` from either side of the socket;
 * - a client whose socket stops draining is dropped instead of buffering
 *   without bound;
 * - no listener is attached to a shared emitter per client.
 */

export interface SseHubOptions {
  heartbeatIntervalMs?: number;
  /** Reconnect delay advertised to the browser's EventSource. */
  retryMs?: number;
  /** Drop a client once this much unflushed data has queued on its socket. */
  maxBufferedBytes?: number;
  /** Called whenever the attached client count changes. */
  onClientCountChange?: (count: number, previous: number) => void;
}

interface SseClient {
  id: number;
  res: ServerResponse;
  connectedAt: number;
}

const DEFAULTS = {
  heartbeatIntervalMs: 15_000,
  retryMs: 3000,
  maxBufferedBytes: 1024 * 1024,
};

export class SseHub {
  private readonly clients = new Map<number, SseClient>();
  private readonly options: Required<Omit<SseHubOptions, 'onClientCountChange'>>;
  private readonly onClientCountChange: SseHubOptions['onClientCountChange'];
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private nextId = 1;
  private closed = false;

  constructor(options: SseHubOptions = {}) {
    this.options = {
      heartbeatIntervalMs: options.heartbeatIntervalMs ?? DEFAULTS.heartbeatIntervalMs,
      retryMs: options.retryMs ?? DEFAULTS.retryMs,
      maxBufferedBytes: options.maxBufferedBytes ?? DEFAULTS.maxBufferedBytes,
    };
    this.onClientCountChange = options.onClientCountChange;
  }

  get clientCount(): number {
    return this.clients.size;
  }

  /** True when a heartbeat timer is currently allocated. Used by leak tests. */
  get hasHeartbeatTimer(): boolean {
    return this.heartbeat !== null;
  }

  /**
   * Register a request as an SSE client and send the opening frames.
   * Returns the client id, or null if the hub is already closed.
   */
  attach(req: IncomingMessage, res: ServerResponse, initial?: { event: string; data: unknown }): number | null {
    if (this.closed) {
      res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('braniac is shutting down');
      return null;
    }

    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      // Defeats proxy buffering that would otherwise delay live updates.
      'x-accel-buffering': 'no',
    });

    // Keep the connection open indefinitely; the heartbeat proves liveness.
    req.socket.setTimeout(0);
    req.socket.setNoDelay(true);
    req.socket.setKeepAlive(true);

    const client: SseClient = { id: this.nextId++, res, connectedAt: Date.now() };
    const previous = this.clients.size;
    this.clients.set(client.id, client);

    res.write(`retry: ${this.options.retryMs}\n\n`);
    if (initial) this.writeTo(client, initial.event, initial.data);

    const detach = () => this.detach(client.id);
    res.on('close', detach);
    res.on('error', detach);
    req.on('aborted', detach);
    req.on('error', detach);

    this.startHeartbeat();
    this.onClientCountChange?.(this.clients.size, previous);
    return client.id;
  }

  /** Remove a client and release its socket. Safe to call more than once. */
  detach(id: number): void {
    const client = this.clients.get(id);
    if (client === undefined) return;

    const previous = this.clients.size;
    this.clients.delete(id);
    client.res.removeAllListeners('close');
    client.res.removeAllListeners('error');
    client.res.end();

    this.stopHeartbeatIfIdle();
    this.onClientCountChange?.(this.clients.size, previous);
  }

  broadcast(event: string, data: unknown): void {
    if (this.clients.size === 0) return;
    const payload = JSON.stringify(data);
    for (const client of [...this.clients.values()]) {
      this.writeRaw(client, `event: ${event}\ndata: ${payload}\n\n`);
    }
  }

  /** Stop the hub, close every client, and release the heartbeat timer. */
  close(): void {
    this.closed = true;
    for (const id of [...this.clients.keys()]) {
      this.detach(id);
    }
    this.clearHeartbeat();
  }

  private writeTo(client: SseClient, event: string, data: unknown): void {
    this.writeRaw(client, `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  private writeRaw(client: SseClient, frame: string): void {
    if (client.res.writableEnded || client.res.destroyed) {
      this.detach(client.id);
      return;
    }
    try {
      client.res.write(frame);
      if (client.res.writableLength > this.options.maxBufferedBytes) {
        // The peer stopped reading. Drop it rather than growing the buffer.
        client.res.destroy();
        this.detach(client.id);
      }
    } catch {
      this.detach(client.id);
    }
  }

  private startHeartbeat(): void {
    if (this.heartbeat !== null || this.clients.size === 0) return;
    this.heartbeat = setInterval(() => {
      for (const client of [...this.clients.values()]) {
        this.writeRaw(client, `: ping ${Date.now()}\n\n`);
      }
    }, this.options.heartbeatIntervalMs);
    // Never hold the event loop open on account of the heartbeat alone.
    this.heartbeat.unref?.();
  }

  private stopHeartbeatIfIdle(): void {
    if (this.clients.size === 0) this.clearHeartbeat();
  }

  private clearHeartbeat(): void {
    if (this.heartbeat === null) return;
    clearInterval(this.heartbeat);
    this.heartbeat = null;
  }
}
