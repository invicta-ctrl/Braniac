import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_CONFIG,
  validateConfig,
  type BraniacConfig,
} from '../../shared/schemas/config.js';

/**
 * Runtime configuration loading.
 *
 * Precedence, lowest to highest:
 *   built-in defaults -> local config file -> environment overrides
 *
 * `config/example.json` is documentation, not runtime input: it is never loaded
 * automatically, so a tracked example can never silently become the effective
 * configuration. `config/local.json` is machine-specific and stays untracked.
 */

export const LOCAL_CONFIG_RELATIVE_PATH = 'config/local.json';
export const EXAMPLE_CONFIG_RELATIVE_PATH = 'config/example.json';

export interface LoadedConfig {
  config: BraniacConfig;
  /** Human-readable provenance, e.g. `config/local.json + environment`. */
  source: string;
  /** Absolute path of the file that was read, when one was. */
  filePath: string | null;
  errors: string[];
  warnings: string[];
}

/** Repository root, resolved from this module's location in `dist/` or `src/`. */
export function resolveRepoRoot(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  // dist/node/server/config -> repo root is four levels up; src/server/config
  // is three. Walk upward until package.json is found instead of guessing.
  let current = here;
  for (let depth = 0; depth < 6; depth += 1) {
    if (fs.existsSync(path.join(current, 'package.json'))) return current;
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return process.cwd();
}

export function loadConfig(options: { repoRoot?: string; env?: NodeJS.ProcessEnv } = {}): LoadedConfig {
  const repoRoot = options.repoRoot ?? resolveRepoRoot();
  const env = options.env ?? process.env;

  const explicitPath = env.BRANIAC_CONFIG?.trim();
  const filePath =
    explicitPath !== undefined && explicitPath !== ''
      ? path.resolve(repoRoot, explicitPath)
      : path.join(repoRoot, LOCAL_CONFIG_RELATIVE_PATH);

  const errors: string[] = [];
  const warnings: string[] = [];
  let raw: unknown;
  let usedFile: string | null = null;

  if (fs.existsSync(filePath)) {
    try {
      raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      usedFile = filePath;
    } catch (error) {
      errors.push(
        `${path.relative(repoRoot, filePath)} is not valid JSON: ${
          error instanceof Error ? error.message : 'parse failed'
        }`,
      );
    }
  } else if (explicitPath !== undefined && explicitPath !== '') {
    errors.push(`BRANIAC_CONFIG points at a file that does not exist`);
  } else {
    warnings.push(
      `${LOCAL_CONFIG_RELATIVE_PATH} not found; using built-in defaults (run install-local to create it)`,
    );
  }

  const validated = validateConfig(raw);
  errors.push(...validated.errors);
  warnings.push(...validated.warnings);

  const { config, applied } = applyEnvOverrides(validated.config, env, errors);

  const sources = [
    usedFile === null ? 'defaults' : path.relative(repoRoot, usedFile).replace(/\\/g, '/'),
    ...(applied.length > 0 ? [`env(${applied.join(', ')})`] : []),
  ];

  return { config, source: sources.join(' + '), filePath: usedFile, errors, warnings };
}

/** `BRANIAC_HOST` / `BRANIAC_PORT` win over the file so scripts can retarget. */
function applyEnvOverrides(
  config: BraniacConfig,
  env: NodeJS.ProcessEnv,
  errors: string[],
): { config: BraniacConfig; applied: string[] } {
  const applied: string[] = [];
  const next: BraniacConfig = { ...config };

  const host = env.BRANIAC_HOST?.trim();
  if (host !== undefined && host !== '') {
    next.host = host;
    applied.push('BRANIAC_HOST');
  }

  const portRaw = env.BRANIAC_PORT?.trim();
  if (portRaw !== undefined && portRaw !== '') {
    const port = Number(portRaw);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      errors.push(`BRANIAC_PORT must be an integer between 1 and 65535 (got ${portRaw})`);
    } else {
      next.port = port;
      applied.push('BRANIAC_PORT');
    }
  }

  return { config: next, applied };
}

export { DEFAULT_CONFIG };
