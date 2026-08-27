import type { ProjectEntryConfig } from '../../shared/schemas/config.js';
import type { RegistryAttribution, RegistryEntry } from '../../shared/types/core.js';
import { projectIdForRoot } from '../adapters/astral/normalize.js';
import { attributionOf, type RegistrySource } from './source.js';

/**
 * Interim registry backed by local configuration.
 *
 * This exists so BR-001 does not depend on Context Vault, which is a later
 * phase. It is explicitly **non-authoritative**: it is a convenience list the
 * owner maintains, not repository governance, and it says so in its own
 * attribution so the UI can label it honestly.
 *
 * Replacing it with Context Vault means implementing another `RegistrySource`
 * and changing which one is wired in — nothing downstream of the registry
 * needs to know the difference.
 */
export const CONFIG_REGISTRY_SOURCE_ID = 'config';

export class ConfigRegistrySource implements RegistrySource {
  readonly id = CONFIG_REGISTRY_SOURCE_ID;
  readonly label = 'Local configuration';
  readonly authoritative = false;

  constructor(private readonly entries: readonly ProjectEntryConfig[]) {}

  attribution(): RegistryAttribution {
    return attributionOf(this);
  }

  /**
   * Normalized entries, de-duplicated by identity.
   *
   * Two config entries pointing at the same root — differing only by separator
   * style or trailing slash — are one project, and the first label wins.
   */
  async list(): Promise<RegistryEntry[]> {
    const byId = new Map<string, RegistryEntry>();

    for (const entry of this.entries) {
      const root = entry.root.trim();
      if (root === '') continue;

      const projectId = projectIdForRoot(root);
      if (byId.has(projectId)) continue;

      byId.set(projectId, {
        projectId,
        root,
        label: entry.label === undefined || entry.label.trim() === '' ? null : entry.label.trim(),
      });
    }

    return [...byId.values()];
  }
}
