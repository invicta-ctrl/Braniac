/**
 * Reads the Astral bearer token from a protected file so the Braniac lifecycle
 * can inject it into the runtime's own environment.
 *
 * The credential exists in exactly two places at runtime: the protected file on
 * disk, and the environment of the one child process that needs it. It is never
 * written to configuration, Git, the API, the UI, a log, a command line, or a
 * persistent environment variable — and this module never returns it to any
 * caller that only wants to report status.
 *
 * Kept in plain ESM alongside the launcher because `doctor` must be able to
 * report the binding before anything is built.
 */

import fs from 'node:fs';
import path from 'node:path';

/** Result of inspecting the configured token file. Carries no secret. */
export function inspectTokenFile(repoRoot, tokenFile) {
  if (tokenFile === null || tokenFile === undefined || String(tokenFile).trim() === '') {
    return { configured: false, status: 'not-configured', detail: 'No astral.tokenFile configured' };
  }

  const resolved = path.resolve(repoRoot, String(tokenFile));

  // A credential inside the working tree is one `git add -A` from being
  // committed. Refuse it rather than trusting .gitignore to hold.
  const insideRepo =
    resolved === repoRoot || resolved.startsWith(repoRoot + path.sep);
  if (insideRepo) {
    return {
      configured: true,
      status: 'unsafe-location',
      detail: 'token file is inside the repository; move it outside the working tree',
      path: resolved,
    };
  }

  if (!fs.existsSync(resolved)) {
    return { configured: true, status: 'missing', detail: 'token file does not exist', path: resolved };
  }

  let raw;
  try {
    raw = fs.readFileSync(resolved, 'utf8');
  } catch {
    return { configured: true, status: 'unreadable', detail: 'token file could not be read', path: resolved };
  }

  const token = raw.trim();
  if (token === '') {
    return { configured: true, status: 'empty', detail: 'token file is empty', path: resolved };
  }
  if (/\s/.test(token)) {
    return {
      configured: true,
      status: 'malformed',
      detail: 'token file must contain the token on a single line',
      path: resolved,
    };
  }

  // Length only — never the value.
  return {
    configured: true,
    status: 'ok',
    detail: `token available (${token.length} characters)`,
    path: resolved,
    length: token.length,
  };
}

/**
 * The token itself, or null.
 *
 * Deliberately separate from `inspectTokenFile` so status reporting can never
 * accidentally hold the secret.
 */
export function readToken(repoRoot, tokenFile) {
  const info = inspectTokenFile(repoRoot, tokenFile);
  if (info.status !== 'ok') return null;
  return fs.readFileSync(info.path, 'utf8').trim();
}

/**
 * Environment additions for the Braniac child process.
 *
 * Returns an empty object when no token is available, so start still succeeds
 * and the adapter reports the authentication problem truthfully rather than the
 * launcher refusing to run.
 */
export function tokenEnvironment(repoRoot, config) {
  const envVar = config?.astral?.tokenEnvVar ?? 'ASTRAL_BRIDGE_HTTP_TOKEN';
  const token = readToken(repoRoot, config?.astral?.tokenFile ?? null);
  return token === null ? {} : { [envVar]: token };
}
