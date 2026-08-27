import { useCallback, useState } from 'react';

import type { ProjectState } from '../../shared/types/core.js';

/**
 * The operator's chosen project, remembered across reloads.
 *
 * Selection is a *view* concern: it decides what the console focuses on and
 * carries the exact identity a future authorized command would need. It grants
 * nothing and triggers nothing — BR-001 adds the target identity, not the
 * commands.
 *
 * Stored client-side rather than on the server: it is per-browser preference,
 * not runtime state, and putting it in the shared envelope would make one
 * browser's focus change what another sees.
 */

const STORAGE_KEY = 'braniac.activeProjectId';

function readStored(): string | null {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value === null || value === '' ? null : value;
  } catch {
    // Private mode or a blocked store: selection simply does not persist.
    return null;
  }
}

function writeStored(projectId: string | null): void {
  try {
    if (projectId === null) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, projectId);
  } catch {
    // Non-fatal; the selection still applies for this session.
  }
}

export interface ActiveProject {
  /** The chosen project, or null when nothing is chosen or it is gone. */
  project: ProjectState | null;
  /** The stored id, which may name a project not currently listed. */
  activeId: string | null;
  select: (projectId: string | null) => void;
}

export function useActiveProject(projects: ProjectState[]): ActiveProject {
  const [activeId, setActiveId] = useState<string | null>(() => readStored());

  const select = useCallback((projectId: string | null) => {
    setActiveId(projectId);
    writeStored(projectId);
  }, []);

  /*
   * Resolved by lookup rather than synchronised in an effect. A stored id that
   * matches nothing simply resolves to null, so the console falls back to
   * showing every project — and the id survives, because a registered
   * repository that is briefly unreachable is still the one the operator
   * picked. Forgetting it on every outage would be hostile.
   */
  const project = projects.find((entry) => entry.repository.projectId === activeId) ?? null;
  return { project, activeId, select };
}
