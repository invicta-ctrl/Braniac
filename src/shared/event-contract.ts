/** Independent version for the unified Braniac event envelope. */
export const EVENT_SCHEMA_VERSION = '1.0.0';

export const EVENT_CATEGORIES = [
  'runtime',
  'system',
  'adapter',
  'project',
  'attention',
  'stream',
] as const;

export const EVENT_TARGET_KINDS = ['runtime', 'machine', 'adapter', 'project', 'stream'] as const;
export const EVENT_SEMANTICS = ['transition', 'sample'] as const;
export const EVENT_SEVERITIES = ['info', 'warning', 'critical'] as const;

export const EVENT_LIMITS = {
  id: 128,
  type: 96,
  identity: 256,
  text: 512,
  payloadKeys: 32,
  payloadArrayItems: 32,
  payloadDepth: 4,
  payloadBytes: 4096,
} as const;

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export type EventCategory = (typeof EVENT_CATEGORIES)[number];
export type EventTargetKind = (typeof EVENT_TARGET_KINDS)[number];
export type EventSemantics = (typeof EVENT_SEMANTICS)[number];
export type EventSeverity = (typeof EVENT_SEVERITIES)[number];

export interface EventSource {
  adapterId: string;
  origin: string;
}

export interface EventTarget {
  kind: EventTargetKind;
  id: string;
  projectId?: string;
}

export interface BraniacEventEnvelope {
  schemaVersion: string;
  id: string;
  type: string;
  category: EventCategory;
  occurredAt: string;
  source: EventSource;
  target: EventTarget | null;
  severity: EventSeverity | null;
  semantics: EventSemantics;
  dedupeKey: string | null;
  payload: Record<string, JsonValue>;
}

/** Contract 1.0.0 compatibility projection retained in BraniacState.activity. */
export interface LegacyActivityProjection {
  id: string;
  at: string;
  kind: string;
  severity: EventSeverity;
  title: string;
  detail: string | null;
  source: string;
}

export type EventContractFailureCode = 'malformed-event' | 'unsupported-event-version';

export type EventDecodeResult =
  | { ok: true; value: BraniacEventEnvelope }
  | { ok: false; code: EventContractFailureCode; message: string };

export function decodeBraniacEvent(value: unknown): EventDecodeResult {
  if (!isRecord(value)) return malformed('Event envelope is not an object.');
  if (typeof value.schemaVersion !== 'string') {
    return malformed('Event schema version is missing.');
  }
  if (value.schemaVersion !== EVENT_SCHEMA_VERSION) {
    return {
      ok: false,
      code: 'unsupported-event-version',
      message: 'Unsupported event schema version.',
    };
  }
  if (!boundedString(value.id, EVENT_LIMITS.id)) return malformed('Event id is invalid.');
  if (!boundedString(value.type, EVENT_LIMITS.type) || !/^[a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+$/.test(value.type)) {
    return malformed('Event type is invalid.');
  }
  if (!includes(EVENT_CATEGORIES, value.category)) return malformed('Event category is invalid.');
  if (!value.type.startsWith(`${value.category}.`)) {
    return malformed('Event type and category disagree.');
  }
  if (!isTimestamp(value.occurredAt)) return malformed('Event occurredAt is invalid.');
  if (!validSource(value.source)) return malformed('Event source is invalid.');
  if (value.target !== null && !validTarget(value.target)) return malformed('Event target is invalid.');
  if (value.severity !== null && !includes(EVENT_SEVERITIES, value.severity)) {
    return malformed('Event severity is invalid.');
  }
  if (!includes(EVENT_SEMANTICS, value.semantics)) return malformed('Event semantics is invalid.');
  if (value.dedupeKey !== null && !boundedString(value.dedupeKey, EVENT_LIMITS.identity)) {
    return malformed('Event dedupeKey is invalid.');
  }
  if (!isJsonObject(value.payload) || serializedBytes(value.payload) > EVENT_LIMITS.payloadBytes) {
    return malformed('Event payload is not bounded JSON.');
  }
  if (hasUnredactedSensitiveValue(value.payload)) {
    return malformed('Event payload contains an unredacted sensitive field.');
  }
  return { ok: true, value: value as unknown as BraniacEventEnvelope };
}

export function normalizeEventPayload(input: Record<string, unknown>): Record<string, JsonValue> {
  const normalized = normalizeObject(input, 0);
  if (serializedBytes(normalized) <= EVENT_LIMITS.payloadBytes) return normalized;

  return {
    title: eventText(normalized.title, 'Event'),
    detail: 'Event payload exceeded the bounded contract and was truncated.',
    truncated: true,
  };
}

export function eventToLegacyActivity(event: BraniacEventEnvelope): LegacyActivityProjection {
  const severity = event.severity ?? 'info';
  return {
    id: event.id,
    at: event.occurredAt,
    kind: event.type,
    severity,
    title: eventText(event.payload.title, event.type),
    detail: nullableEventText(event.payload.detail),
    source:
      event.target?.projectId ??
      (event.source.adapterId === 'runtime' ? 'braniac' : event.source.adapterId),
  };
}

function normalizeObject(input: Record<string, unknown>, depth: number): Record<string, JsonValue> {
  const output: Record<string, JsonValue> = {};
  for (const [key, value] of Object.entries(input).slice(0, EVENT_LIMITS.payloadKeys)) {
    const safeKey = key.slice(0, EVENT_LIMITS.identity);
    if (isSensitiveKey(safeKey)) {
      output[safeKey] = '[redacted]';
      continue;
    }
    const normalized = normalizeValue(value, depth + 1);
    if (normalized !== undefined) output[safeKey] = normalized;
  }
  return output;
}

function normalizeValue(value: unknown, depth: number): JsonValue | undefined {
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.slice(0, EVENT_LIMITS.text);
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (depth > EVENT_LIMITS.payloadDepth) return '[depth-bounded]';
  if (Array.isArray(value)) {
    return value
      .slice(0, EVENT_LIMITS.payloadArrayItems)
      .map((entry) => normalizeValue(entry, depth + 1))
      .filter((entry): entry is JsonValue => entry !== undefined);
  }
  if (isRecord(value)) return normalizeObject(value, depth);
  return undefined;
}

function isJsonObject(value: unknown): value is Record<string, JsonValue> {
  return isRecord(value) && Object.values(value).every((entry) => isJsonValue(entry, 0));
}

function isJsonValue(value: unknown, depth: number): value is JsonValue {
  if (value === null || typeof value === 'boolean') return true;
  if (typeof value === 'string') return value.length <= EVENT_LIMITS.text;
  if (typeof value === 'number') return Number.isFinite(value);
  if (depth > EVENT_LIMITS.payloadDepth) return false;
  if (Array.isArray(value)) {
    return value.length <= EVENT_LIMITS.payloadArrayItems && value.every((entry) => isJsonValue(entry, depth + 1));
  }
  return (
    isRecord(value) &&
    Object.keys(value).length <= EVENT_LIMITS.payloadKeys &&
    Object.entries(value).every(
      ([key, entry]) => key.length <= EVENT_LIMITS.identity && isJsonValue(entry, depth + 1),
    )
  );
}

function validSource(value: unknown): value is EventSource {
  return (
    isRecord(value) &&
    boundedString(value.adapterId, EVENT_LIMITS.identity) &&
    boundedString(value.origin, EVENT_LIMITS.identity)
  );
}

function validTarget(value: unknown): value is EventTarget {
  return (
    isRecord(value) &&
    includes(EVENT_TARGET_KINDS, value.kind) &&
    boundedString(value.id, EVENT_LIMITS.identity) &&
    (value.projectId === undefined || boundedString(value.projectId, EVENT_LIMITS.identity))
  );
}

function eventText(value: JsonValue | undefined, fallback: string): string {
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

function nullableEventText(value: JsonValue | undefined): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function isSensitiveKey(key: string): boolean {
  return /(?:authorization|cookie|credential|password|private[_-]?key|secret|session|token)/i.test(key);
}

function hasUnredactedSensitiveValue(value: JsonValue): boolean {
  if (Array.isArray(value)) return value.some(hasUnredactedSensitiveValue);
  if (!isRecord(value)) return false;
  return Object.entries(value).some(
    ([key, entry]) =>
      (isSensitiveKey(key) && entry !== '[redacted]') || hasUnredactedSensitiveValue(entry as JsonValue),
  );
}

function boundedString(value: unknown, limit: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= limit;
}

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function serializedBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

function includes<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (values as readonly string[]).includes(value);
}

function malformed(message: string): EventDecodeResult {
  return { ok: false, code: 'malformed-event', message };
}
