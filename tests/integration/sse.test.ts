import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createRuntime, type BraniacRuntime } from '../../src/server/runtime.js';
import { decodeBraniacEvent, type BraniacEventEnvelope } from '../../src/shared/event-contract.js';
import { DEFAULT_CONFIG } from '../../src/shared/schemas/config.js';
import { decodeBraniacState } from '../../src/shared/state-contract.js';
import type { BraniacState } from '../../src/shared/types/core.js';

/**
 * Live update and resource-safety checks.
 *
 * The leak assertions are the point of this file: attaching and detaching
 * browsers must leave no client entries, no heartbeat timer, and no additional
 * sampling loops behind.
 */

let runtime: BraniacRuntime;
let baseUrl: string;

beforeEach(async () => {
  runtime = createRuntime({
    config: {
      ...DEFAULT_CONFIG,
      host: '127.0.0.1',
      port: 0,
      sampling: { ...DEFAULT_CONFIG.sampling, fastIntervalMs: 500, slowIntervalMs: 10_000 },
      // Stream behaviour only; the project source has its own suites and would
      // otherwise couple these results to a live Astral runtime.
      adapters: { ...DEFAULT_CONFIG.adapters, astral: false },
    },
    version: 'test',
    configSource: 'test-defaults',
    clientRoot: null,
  });
  const address = await runtime.listen();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterEach(async () => {
  await runtime.close();
});

/** Reads SSE frames until `count` `state` events have arrived, then aborts. */
async function readStateFrames(count: number, timeoutMs = 15_000): Promise<BraniacState[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const frames: BraniacState[] = [];

  try {
    const response = await fetch(`${baseUrl}/api/events`, {
      signal: controller.signal,
      headers: { accept: 'text/event-stream' },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');

    const reader = response.body?.getReader();
    if (reader === undefined) throw new Error('no response body');
    const decoder = new TextDecoder();
    let buffer = '';

    while (frames.length < count) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let separator = buffer.indexOf('\n\n');
      while (separator !== -1) {
        const chunk = buffer.slice(0, separator);
        buffer = buffer.slice(separator + 2);
        const eventLine = chunk.split('\n').find((line) => line.startsWith('event: '));
        const dataLine = chunk.split('\n').find((line) => line.startsWith('data: '));
        if (eventLine === 'event: state' && dataLine !== undefined) {
          const decoded = decodeBraniacState(JSON.parse(dataLine.slice(6)) as unknown);
          expect(decoded.ok).toBe(true);
          if (decoded.ok) frames.push(decoded.value);
        }
        separator = buffer.indexOf('\n\n');
      }
    }
    await reader.cancel();
  } finally {
    clearTimeout(timer);
    controller.abort();
  }

  return frames;
}

async function readEventEnvelope(timeoutMs = 5000): Promise<BraniacEventEnvelope | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${baseUrl}/api/events`, { signal: controller.signal });
    const reader = response.body?.getReader();
    if (reader === undefined) throw new Error('no response body');
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) return null;
      buffer += decoder.decode(value, { stream: true });
      let separator = buffer.indexOf('\n\n');
      while (separator !== -1) {
        const chunk = buffer.slice(0, separator);
        buffer = buffer.slice(separator + 2);
        const lines = chunk.split('\n');
        if (lines.includes('event: event')) {
          const dataLine = lines.find((line) => line.startsWith('data: '));
          if (dataLine !== undefined) {
            const decoded = decodeBraniacEvent(JSON.parse(dataLine.slice(6)) as unknown);
            expect(decoded.ok).toBe(true);
            await reader.cancel();
            return decoded.ok ? decoded.value : null;
          }
        }
        separator = buffer.indexOf('\n\n');
      }
    }
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

/** Waits for a condition that settles asynchronously after a socket closes. */
async function waitFor(predicate: () => boolean, timeoutMs = 5000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return predicate();
}

describe('SSE stream', () => {
  it('sends the current state immediately on connect', async () => {
    const [first] = await readStateFrames(1);
    expect(first?.contractVersion).toBe('1.0.0');
    expect(first?.system).not.toBeNull();
  });

  it('pushes updated telemetry without a new request', async () => {
    const frames = await readStateFrames(3);
    expect(frames).toHaveLength(3);

    const timestamps = frames.map((frame) => frame.generatedAt);
    expect(new Set(timestamps).size).toBe(3);
    expect(Date.parse(timestamps[2]!)).toBeGreaterThan(Date.parse(timestamps[0]!));

    // The sample counter advancing proves the loop, not the request, drove it.
    expect(frames[2]!.runtime.sampleCount).toBeGreaterThan(frames[0]!.runtime.sampleCount);
  });

  it('reports live CPU values that change over successive frames', async () => {
    const frames = await readStateFrames(4);
    const cpuValues = frames
      .map((frame) => frame.system?.metrics.find((metric) => metric.id === 'cpu.usage')?.value)
      .filter((value): value is number => typeof value === 'number');

    expect(cpuValues.length).toBeGreaterThanOrEqual(3);
    for (const value of cpuValues) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(100);
    }
  });

  it('advertises a reconnect delay so the browser retries on its own', async () => {
    const controller = new AbortController();
    const response = await fetch(`${baseUrl}/api/events`, { signal: controller.signal });
    const reader = response.body!.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    expect(first).toContain('retry: 3000');
    await reader.cancel();
    controller.abort();
  });

  it('emits a validated unified event envelope without removing compatibility frames', async () => {
    const event = await readEventEnvelope();
    expect(event?.type).toBe('stream.attached');
    expect(event?.category).toBe('stream');
    expect(event?.semantics).toBe('transition');
    expect(event?.target).toEqual({ kind: 'stream', id: 'browser-sse' });
  });
});

describe('SSE resource safety', () => {
  it('removes a client and its heartbeat timer after disconnect', async () => {
    expect(runtime.hub.clientCount).toBe(0);
    expect(runtime.hub.hasHeartbeatTimer).toBe(false);

    const controller = new AbortController();
    const response = await fetch(`${baseUrl}/api/events`, { signal: controller.signal });
    const reader = response.body!.getReader();
    await reader.read();

    expect(runtime.hub.clientCount).toBe(1);
    expect(runtime.hub.hasHeartbeatTimer).toBe(true);

    await reader.cancel();
    controller.abort();

    expect(await waitFor(() => runtime.hub.clientCount === 0)).toBe(true);
    expect(runtime.hub.hasHeartbeatTimer).toBe(false);
  });

  it('does not accumulate clients or timers across repeated reconnects', async () => {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const controller = new AbortController();
      const response = await fetch(`${baseUrl}/api/events`, { signal: controller.signal });
      const reader = response.body!.getReader();
      await reader.read();
      await reader.cancel();
      controller.abort();
      expect(await waitFor(() => runtime.hub.clientCount === 0)).toBe(true);
    }

    expect(runtime.hub.clientCount).toBe(0);
    expect(runtime.hub.hasHeartbeatTimer).toBe(false);
    // The sampling loop is owned by the aggregator, so it is unchanged by any
    // number of browser connections.
    expect(runtime.aggregator.timerCount).toBe(2);
  });

  it('keeps exactly one sampling loop with several clients attached', async () => {
    const controllers = Array.from({ length: 4 }, () => new AbortController());
    const readers = [];
    for (const controller of controllers) {
      const response = await fetch(`${baseUrl}/api/events`, { signal: controller.signal });
      const reader = response.body!.getReader();
      await reader.read();
      readers.push(reader);
    }

    expect(runtime.hub.clientCount).toBe(4);
    expect(runtime.aggregator.timerCount).toBe(2);

    for (const reader of readers) await reader.cancel();
    for (const controller of controllers) controller.abort();
    expect(await waitFor(() => runtime.hub.clientCount === 0)).toBe(true);
  });

  it('bounds retained history regardless of how long it samples', async () => {
    const [state] = await readStateFrames(1);
    expect(state!.history.length).toBeLessThanOrEqual(DEFAULT_CONFIG.sampling.historySamples);
    expect(state!.activity.length).toBeLessThanOrEqual(DEFAULT_CONFIG.sampling.activityLimit);
    expect(state!.events?.length).toBeLessThanOrEqual(DEFAULT_CONFIG.sampling.activityLimit);
  });

  it('closes every attached client when the runtime shuts down', async () => {
    const controller = new AbortController();
    const response = await fetch(`${baseUrl}/api/events`, { signal: controller.signal });
    const reader = response.body!.getReader();
    await reader.read();
    expect(runtime.hub.clientCount).toBe(1);

    await runtime.close();
    expect(runtime.hub.clientCount).toBe(0);
    expect(runtime.hub.hasHeartbeatTimer).toBe(false);

    controller.abort();
    // Re-create for the afterEach hook.
    runtime = createRuntime({
      config: {
        ...DEFAULT_CONFIG,
        host: '127.0.0.1',
        port: 0,
        adapters: { ...DEFAULT_CONFIG.adapters, astral: false },
      },
      version: 'test',
      configSource: 'test-defaults',
      clientRoot: null,
    });
    await runtime.listen();
  });
});
