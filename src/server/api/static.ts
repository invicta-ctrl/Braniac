import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { ServerResponse } from 'node:http';

/**
 * Static asset serving for the built frontend.
 *
 * Path handling is deliberately strict: the decoded request path is resolved
 * against the asset root and rejected unless the result stays inside it, so no
 * `..` sequence or encoded separator can read outside `dist/client`.
 */

const CONTENT_TYPES = new Map<string, string>([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.ico', 'image/x-icon'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.map', 'application/json; charset=utf-8'],
]);

export interface StaticSite {
  /** True when a production client build is present. */
  readonly available: boolean;
  readonly root: string;
  serve(pathname: string, res: ServerResponse): Promise<boolean>;
}

export function createStaticSite(root: string): StaticSite {
  const indexPath = path.join(root, 'index.html');

  return {
    get available() {
      return fs.existsSync(indexPath);
    },
    root,
    async serve(pathname, res) {
      if (!fs.existsSync(indexPath)) return false;

      const resolved = resolveWithinRoot(root, pathname);
      if (resolved !== null && (await isFile(resolved))) {
        await sendFile(resolved, res, isImmutableAsset(resolved, root));
        return true;
      }

      // Unknown paths fall back to the SPA entry so client routing works on a
      // hard refresh, but only for navigation-style requests.
      if (path.extname(pathname) === '') {
        await sendFile(indexPath, res, false);
        return true;
      }
      return false;
    },
  };
}

/** Absolute path inside `root`, or null when the request escapes it. */
export function resolveWithinRoot(root: string, pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;

  const relative = decoded.replace(/^\/+/, '');
  const candidate = path.resolve(root, relative === '' ? 'index.html' : relative);
  const normalizedRoot = path.resolve(root);
  if (candidate !== normalizedRoot && !candidate.startsWith(normalizedRoot + path.sep)) {
    return null;
  }
  return candidate;
}

async function isFile(target: string): Promise<boolean> {
  try {
    return (await fsp.stat(target)).isFile();
  } catch {
    return false;
  }
}

/** Vite emits content-hashed files under `assets/`, which are safe to cache. */
function isImmutableAsset(target: string, root: string): boolean {
  return path.relative(root, target).replace(/\\/g, '/').startsWith('assets/');
}

async function sendFile(target: string, res: ServerResponse, immutable: boolean): Promise<void> {
  const body = await fsp.readFile(target);
  res.writeHead(200, {
    'content-type': CONTENT_TYPES.get(path.extname(target).toLowerCase()) ?? 'application/octet-stream',
    'content-length': body.byteLength,
    'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    'x-content-type-options': 'nosniff',
  });
  res.end(body);
}
