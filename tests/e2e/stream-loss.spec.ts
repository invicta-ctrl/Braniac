import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { expect, test } from '@playwright/test';

/**
 * Live-stream loss and recovery against a real Braniac process.
 *
 * This spec manages its own backend on a separate port so it can actually stop
 * it mid-session. Network emulation is not sufficient here: taking the browser
 * "offline" does not close an already-established loopback socket, so it would
 * prove nothing about how the console behaves when Braniac really goes away.
 */

const PORT = 7421;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const ENTRY = path.join(REPO_ROOT, 'dist', 'node', 'server', 'index.js');

let server: ChildProcess | null = null;

function startServer(): ChildProcess {
  return spawn(process.execPath, [ENTRY], {
    cwd: REPO_ROOT,
    stdio: 'ignore',
    env: {
      ...process.env,
      BRANIAC_PORT: String(PORT),
      BRANIAC_HOST: '127.0.0.1',
      // Keeps this instance from touching the operator's ownership record.
      BRANIAC_STATE_DIR: 'tmp/e2e-stream-loss',
    },
  });
}

async function waitForHealth(timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BASE_URL}/api/health`, {
        signal: AbortSignal.timeout(1500),
      });
      if (response.ok) return;
    } catch {
      // Not up yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error('secondary Braniac instance never became healthy');
}

async function stopServer(child: ChildProcess | null): Promise<void> {
  if (child === null || child.exitCode !== null) return;
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
  child.kill('SIGTERM');
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5000))]);
  if (child.exitCode === null) child.kill('SIGKILL');
}

test.beforeAll(async () => {
  server = startServer();
  await waitForHealth();
});

test.afterAll(async () => {
  await stopServer(server);
  server = null;
});

test('surfaces stream loss and recovers without a page reload', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.goto(BASE_URL);
  await expect(page.getByRole('status').first()).toContainText('live');
  await expect(page.getByRole('region', { name: 'Attention' })).toBeVisible();

  // Stop the real backend out from under the browser.
  await stopServer(server);
  server = null;

  await expect(page.locator('.banner')).toContainText('Live stream lost', { timeout: 30_000 });
  await expect(page.getByRole('status').first()).toContainText('reconnecting');

  // The loss is raised as a critical attention item, above healthy information.
  await expect(page.locator('.attention__item--critical').first()).toContainText(
    'Live stream disconnected',
  );
  // The last known telemetry is still shown, and still labelled as not live.
  await expect(page.getByRole('region', { name: 'Load' })).toBeVisible();

  // Bring Braniac back; the browser must recover on its own.
  server = startServer();
  await waitForHealth();

  await expect(page.locator('.banner')).toBeHidden({ timeout: 30_000 });
  await expect(page.getByRole('status').first()).toContainText('live');

  const navigations = await page.evaluate(
    () => performance.getEntriesByType('navigation').length,
  );
  expect(navigations).toBe(1);
  expect(pageErrors).toEqual([]);
});
