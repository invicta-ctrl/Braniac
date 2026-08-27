import type { AdapterHealth } from '../../shared/types/core.js';
import type { AdapterToggles } from '../../shared/schemas/config.js';

/**
 * Adapter identity registry.
 *
 * The Astral, Cognee, Tokscale, and model-router adapter boundaries are
 * preserved from the accepted architecture but are not implemented in this
 * slice. They are reported with an explicitly truthful status — `disabled` when
 * configuration turned them off, `unconfigured`/`unknown` when enabled but not
 * yet implemented — so the UI never implies success or failure that was not observed.
 */

export interface AdapterDescriptor {
  id: keyof AdapterToggles;
  label: string;
  required: boolean;
  /** Slice that implements the adapter, surfaced as truthful detail text. */
  plannedIn: string | null;
}

export const ADAPTER_REGISTRY: readonly AdapterDescriptor[] = [
  { id: 'system', label: 'System telemetry', required: true, plannedIn: null },
  { id: 'astral', label: 'Astral Bridge', required: false, plannedIn: null },
  { id: 'cognee', label: 'Cognee memory', required: false, plannedIn: 'a later slice' },
  { id: 'tokscale', label: 'Tokscale usage', required: false, plannedIn: 'a later slice' },
  { id: 'modelRouter', label: 'Model router', required: false, plannedIn: 'a later slice' },
];

/** Adapters that have a real implementation and report their own health. */
const IMPLEMENTED = new Set(['system', 'astral']);

/** Health entries for every adapter that has no implementation in this slice. */
export function pendingAdapterHealth(toggles: AdapterToggles): AdapterHealth[] {
  return ADAPTER_REGISTRY.filter((descriptor) => !IMPLEMENTED.has(descriptor.id)).map((descriptor) => {
    const enabled = toggles[descriptor.id];
    return {
      id: descriptor.id,
      label: descriptor.label,
      status: enabled ? 'unconfigured' : 'disabled',
      freshness: enabled ? 'unknown' : 'disabled',
      required: descriptor.required,
      lastSuccessAt: null,
      lastErrorAt: null,
      lastError: null,
      detail: enabled
        ? `Enabled in configuration but not implemented yet (${descriptor.plannedIn ?? 'later slice'})`
        : 'Disabled in configuration',
    };
  });
}
