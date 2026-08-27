import { useEffect, useRef, useState } from 'react';

import { decodeBraniacState } from '../../shared/state-contract.js';
import type { BraniacState } from '../../shared/types/core.js';

/**
 * The only data path in the frontend.
 *
 * One `EventSource` per browser tab receives the state the backend already
 * sampled. Nothing in the UI polls: no component may fetch telemetry on its
 * own, which is what keeps the sampling cost independent of how many panels are
 * on screen.
 */

export type StreamStatus = 'connecting' | 'live' | 'reconnecting';

/**
 * How often the watchdog checks for a silently dead stream, and the floor for
 * how long it waits before declaring one.
 */
const WATCHDOG_TICK_MS = 1000;
const MIN_SILENCE_MS = 8000;

export interface BraniacStream {
  state: BraniacState | null;
  status: StreamStatus;
  /** Epoch ms of the last frame received, or null before the first one. */
  lastFrameAt: number | null;
  /** Epoch ms of when the stream dropped, or null while healthy. */
  disconnectedSince: number | null;
  /** How many times the browser has re-established the stream. */
  reconnectCount: number;
  /** Rejected normalized frame; last-known-good state remains visible. */
  contractError: string | null;
}

export function useBraniacStream(endpoint = '/api/events'): BraniacStream {
  const [state, setState] = useState<BraniacState | null>(null);
  const [status, setStatus] = useState<StreamStatus>('connecting');
  const [lastFrameAt, setLastFrameAt] = useState<number | null>(null);
  const [disconnectedSince, setDisconnectedSince] = useState<number | null>(null);
  const [reconnectCount, setReconnectCount] = useState(0);
  const [contractError, setContractError] = useState<string | null>(null);
  // Bumping this tears down the current EventSource and opens a fresh one.
  const [generation, setGeneration] = useState(0);
  const hasConnectedRef = useRef(false);
  // Read by the watchdog without making it a dependency of the stream effect.
  const lastFrameRef = useRef<number | null>(null);
  const silenceLimitRef = useRef(MIN_SILENCE_MS);
  const retryNotBeforeRef = useRef(0);

  useEffect(() => {
    const source = new EventSource(endpoint);

    const handleState = (event: MessageEvent<string>) => {
      let raw: unknown;
      try {
        raw = JSON.parse(event.data) as unknown;
      } catch {
        setContractError('Malformed state frame rejected. Last-known-good state is preserved.');
        return;
      }
      const decoded = decodeBraniacState(raw);
      if (!decoded.ok) {
        setContractError(`${decoded.message} Last-known-good state is preserved.`);
        return;
      }
      const parsed = decoded.value;
      setContractError(null);
      setState(parsed);

      const now = Date.now();
      lastFrameRef.current = now;
      // Tolerate a few missed samples before calling the stream dead.
      silenceLimitRef.current = Math.max(
        MIN_SILENCE_MS,
        parsed.runtime.fastSamplingIntervalMs * 4,
      );

      retryNotBeforeRef.current = 0;

      setLastFrameAt(now);
      setDisconnectedSince(null);
      setStatus('live');
      if (hasConnectedRef.current) {
        setReconnectCount((count) => count + 1);
        hasConnectedRef.current = false;
      }
    };

    source.addEventListener('state', handleState as EventListener);
    source.onopen = () => {
      setStatus('live');
      setDisconnectedSince(null);
    };
    source.onerror = () => {
      // EventSource retries on its own using the server's `retry:` hint.
      hasConnectedRef.current = true;
      setStatus('reconnecting');
      setDisconnectedSince((since) => since ?? Date.now());
    };

    /*
     * `EventSource` only reports an error when the connection actually closes.
     * A network that goes away silently — sleep, VPN drop, unplugged cable —
     * leaves the socket open and no event ever fires, so without this watchdog
     * the console would keep presenting the last frame as live indefinitely.
     */
    const watchdog = setInterval(() => {
      const lastFrame = lastFrameRef.current;
      if (lastFrame === null) return;

      const now = Date.now();
      if (now - lastFrame <= silenceLimitRef.current) return;

      setStatus('reconnecting');
      setDisconnectedSince((since) => since ?? lastFrame);

      // The socket may be open but dead, so the browser will not retry by
      // itself. Force a fresh connection, rate-limited to one per window.
      if (now < retryNotBeforeRef.current) return;
      retryNotBeforeRef.current = now + silenceLimitRef.current;
      hasConnectedRef.current = true;
      setGeneration((value) => value + 1);
    }, WATCHDOG_TICK_MS);

    return () => {
      clearInterval(watchdog);
      source.removeEventListener('state', handleState as EventListener);
      source.close();
    };
  }, [endpoint, generation]);

  return { state, status, lastFrameAt, disconnectedSince, reconnectCount, contractError };
}

/** One-shot fetch used by screens that need config rather than live telemetry. */
export async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal, headers: { accept: 'application/json' } });
  if (!response.ok) {
    throw new Error(`${url} responded ${response.status}`);
  }
  return (await response.json()) as T;
}
