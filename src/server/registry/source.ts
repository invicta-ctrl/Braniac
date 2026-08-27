import type { RegistryAttribution, RegistryEntry } from '../../shared/types/core.js';

/**
 * A named provider of the projects Braniac should know about.
 *
 * Braniac must not become a second source of truth for repository governance.
 * The registry answers "which projects exist" only; what each one is *doing*
 * still comes from a project source that reads it live.
 *
 * The accepted authority order is Context Vault first, reconciled against what
 * a project source can currently reach. Until Context Vault is integrated,
 * an interim source fills the role and reports `authoritative: false`, so
 * swapping it later is a source change rather than a rewrite.
 */
export interface RegistrySource {
  readonly id: string;
  readonly label: string;
  /**
   * False for interim sources. A non-authoritative list must never be
   * presented as governance, and the UI says which kind it is.
   */
  readonly authoritative: boolean;
  /** Never throws: a source that cannot answer returns nothing. */
  list(): Promise<RegistryEntry[]>;
  attribution(): RegistryAttribution;
}

/** Convenience for sources that build their attribution from their identity. */
export function attributionOf(source: {
  id: string;
  label: string;
  authoritative: boolean;
}): RegistryAttribution {
  return { sourceId: source.id, label: source.label, authoritative: source.authoritative };
}
