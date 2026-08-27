import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { FakeAstral, repositoryShapeFixture, twoRepositoryFixture } from '../fixtures/fake-astral.js';

/**
 * The accepted degraded-path matrix, exercised in a real browser.
 *
 * These drive their own Braniac process against a project source this file
 * controls, so every state is reached deterministically instead of depending on
 * whether a live Astral happens to be running. That is the point: the
 * specification requires missing optional adapters to be represented accurately
 * without taking down unrelated views, and a test that skips when the adapter
 * is absent proves nothing about the case it exists to cover.
 */

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const ENTRY = path.join(REPO_ROOT, 'dist', 'node', 'server', 'index.js');

interface BraniacOptions {
  port: number;
  astralEndpoint: string | null;
  astralEnabled?: boolean;
  staleAfterMs?: number;
  refreshIntervalMs?: number;
  requestTimeoutMs?: number;
  /** Interim registry entries, as the owner would configure them. */
  projects?: { root: string; label?: string }[];
}

/** A Braniac runtime owned by this spec, isolated from the operator's own. */
class Braniac {
  private child: ChildProcess | null = null;
  readonly baseUrl: string;
  private readonly configPath: string;

  constructor(private readonly options: BraniacOptions) {
    this.baseUrl = `http://127.0.0.1:${options.port}`;
    this.configPath = path.join('tmp', `e2e-config-${options.port}.json`);
  }

  async start(): Promise<void> {
    fs.mkdirSync(path.join(REPO_ROOT, 'tmp'), { recursive: true });
    fs.writeFileSync(
      path.join(REPO_ROOT, this.configPath),
      JSON.stringify({
        host: '127.0.0.1',
        port: this.options.port,
        adapters: { system: true, astral: this.options.astralEnabled ?? true },
        astral: {
          endpoint: this.options.astralEndpoint ?? 'http://127.0.0.1:1',
          refreshIntervalMs: this.options.refreshIntervalMs ?? 2000,
          requestTimeoutMs: this.options.requestTimeoutMs ?? 4000,
          staleAfterMs: this.options.staleAfterMs ?? 60_000,
        },
        projects: this.options.projects ?? [],
      }),
      'utf8',
    );

    this.child = spawn(process.execPath, [ENTRY], {
      cwd: REPO_ROOT,
      stdio: 'ignore',
      env: {
        ...process.env,
        BRANIAC_CONFIG: this.configPath,
        BRANIAC_STATE_DIR: `tmp/e2e-state-${this.options.port}`,
        // Never inherit a real credential into a fixture-backed run.
        ASTRAL_BRIDGE_HTTP_TOKEN: '',
      },
    });

    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      try {
        const response = await fetch(`${this.baseUrl}/api/health`, {
          signal: AbortSignal.timeout(1500),
        });
        if (response.ok) return;
      } catch {
        // Not up yet.
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error(`Braniac on ${this.options.port} never became healthy`);
  }

  async stop(): Promise<void> {
    if (this.child === null || this.child.exitCode !== null) return;
    const exited = new Promise<void>((resolve) => this.child!.once('exit', () => resolve()));
    this.child.kill('SIGTERM');
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5000))]);
    if (this.child.exitCode === null) this.child.kill('SIGKILL');
    fs.rmSync(path.join(REPO_ROOT, this.configPath), { force: true });
  }

  async adapter(id: string): Promise<{ status: string; detail: string | null } | null> {
    const state = (await (await fetch(`${this.baseUrl}/api/state`)).json()) as {
      adapters: { id: string; status: string; detail: string | null }[];
    };
    return state.adapters.find((entry) => entry.id === id) ?? null;
  }
}

/** Wait for the Astral adapter to settle on a status, or fail with what it is. */
async function waitForAdapterStatus(
  braniac: Braniac,
  expected: string,
  timeoutMs = 25_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let last = 'unknown';
  while (Date.now() < deadline) {
    last = (await braniac.adapter('astral'))?.status ?? 'missing';
    if (last === expected) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`astral adapter stayed "${last}", expected "${expected}"`);
}

/** Machine telemetry must keep working no matter what the project source does. */
async function expectMachineStillWorks(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Machine' }).click();
  await expect(page.getByRole('region', { name: 'Processor' })).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Memory', exact: true }).getByText(/\d+(\.\d+)? [KMGT]B/).first(),
  ).toBeVisible();
  await expect(page.getByRole('status').first()).toContainText('live');
}

test.describe.configure({ mode: 'serial' });

test.describe('project source degraded paths', () => {
  let astral: FakeAstral;
  let braniac: Braniac;
  const PORT = 7431;

  test.beforeAll(async () => {
    astral = new FakeAstral({
      workspaces: twoRepositoryFixture(),
      defaultRoot: 'D:\\work\\alpha',
    });
    const endpoint = await astral.listen();
    braniac = new Braniac({ port: PORT, astralEndpoint: endpoint, staleAfterMs: 4000 });
    await braniac.start();
  });

  test.afterAll(async () => {
    await braniac.stop();
    await astral.close();
  });

  test('healthy: repositories render with real fields', async ({ page }) => {
    astral.down = false;
    astral.malformed = false;
    astral.update({ latencyMs: undefined });
    await waitForAdapterStatus(braniac, 'healthy');

    await page.goto(braniac.baseUrl);
    await page.getByRole('button', { name: 'Projects' }).click();

    const rows = page.locator('.project');
    await expect(rows).toHaveCount(2, { timeout: 20_000 });
    await expect(rows.filter({ hasText: 'alpha' })).toContainText('main');
    await expect(rows.filter({ hasText: 'beta' })).toContainText('feature/x');
    // Divergence and dirty state come from the porcelain, not from a guess.
    await expect(rows.filter({ hasText: 'beta' })).toContainText('dirty');
  });

  test('becomes unavailable after startup: offline state, unrelated views intact', async ({
    page,
  }) => {
    await page.goto(braniac.baseUrl);
    await page.getByRole('button', { name: 'Projects' }).click();
    await expect(page.locator('.project')).toHaveCount(2, { timeout: 20_000 });

    astral.down = true;
    await waitForAdapterStatus(braniac, 'offline');

    // Rows remain, but nothing claims to be live.
    await expect(page.locator('.project').first()).toContainText('offline', { timeout: 20_000 });
    await expect(page.locator('.tag--offline').first()).toBeVisible();
    await expect(page.locator('.tag--live')).toHaveCount(0);

    // The whole point of capability-level degradation.
    await expectMachineStillWorks(page);
  });

  test('recovery: returns to live without a reload', async ({ page }) => {
    astral.down = true;
    await waitForAdapterStatus(braniac, 'offline');

    await page.goto(braniac.baseUrl);
    await page.getByRole('button', { name: 'Projects' }).click();
    await expect(page.locator('.tag--offline').first()).toBeVisible({ timeout: 20_000 });

    astral.down = false;
    await expect(page.locator('.tag--live').first()).toBeVisible({ timeout: 25_000 });
    await expect(page.locator('.project')).toHaveCount(2);

    const navigations = await page.evaluate(
      () => performance.getEntriesByType('navigation').length,
    );
    expect(navigations).toBe(1);
  });

  test('stale: cached values are labelled stale, never live', async ({ page }) => {
    astral.down = false;
    await waitForAdapterStatus(braniac, 'healthy');

    await page.goto(braniac.baseUrl);
    await page.getByRole('button', { name: 'Projects' }).click();
    await expect(page.locator('.tag--live').first()).toBeVisible({ timeout: 20_000 });

    // A source that answers but stops completing sweeps ages the last reading
    // past its freshness window: the data is still shown, but not as live.
    astral.update({ latencyMs: 30_000 });
    await expect(page.locator('.tag--stale').first()).toBeVisible({ timeout: 25_000 });
    await expect(page.locator('.tag--live')).toHaveCount(0);

    astral.update({ latencyMs: undefined });
  });

  test('malformed responses: bounded error state, no crash', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    astral.down = false;
    astral.update({ latencyMs: undefined });
    await waitForAdapterStatus(braniac, 'healthy');

    await page.goto(braniac.baseUrl);
    astral.malformed = true;
    await waitForAdapterStatus(braniac, 'degraded');

    // Reachable but unusable is its own state, distinct from absent.
    const adapter = await braniac.adapter('astral');
    expect(adapter?.status).toBe('degraded');

    await page.getByRole('button', { name: 'Projects' }).click();
    await expect(page.getByRole('region', { name: 'Repositories' })).toBeVisible();
    await expectMachineStillWorks(page);
    expect(pageErrors).toEqual([]);

    astral.malformed = false;
  });

  test('no infinite loader in any state', async ({ page }) => {
    astral.down = true;
    await waitForAdapterStatus(braniac, 'offline');

    await page.goto(braniac.baseUrl);
    for (const view of ['Overview', 'Projects', 'Machine', 'Activity', 'Settings']) {
      await page.getByRole('button', { name: view }).click();
      await expect(page.locator('main')).toBeVisible();
      // Nothing may sit in a perpetual loading state once the stream is live.
      await expect(page.getByText(/loading/i)).toHaveCount(0);
    }
    astral.down = false;
  });
});

test.describe('healthy project source: detail and responsive behaviour', () => {
  let astral: FakeAstral;
  let braniac: Braniac;
  const PORT = 7434;

  test.beforeAll(async () => {
    astral = new FakeAstral({
      workspaces: twoRepositoryFixture(),
      defaultRoot: 'D:\\work\\alpha',
    });
    const endpoint = await astral.listen();
    braniac = new Braniac({ port: PORT, astralEndpoint: endpoint });
    await braniac.start();
    await waitForAdapterStatus(braniac, 'healthy');
  });

  test.afterAll(async () => {
    await braniac.stop();
    await astral.close();
  });

  test('a row opens a read-only detail panel with real fields', async ({ page }) => {
    await page.goto(braniac.baseUrl);
    await page.getByRole('button', { name: 'Projects' }).click();

    const row = page.locator('.project').filter({ hasText: 'beta' });
    await expect(row).toBeVisible({ timeout: 20_000 });
    await row.click();

    const detail = page.getByRole('complementary', { name: 'beta detail' });
    await expect(detail).toBeVisible();
    // Exact matches: "HEAD" would otherwise also match "Ahead / behind".
    await expect(detail.getByText('Branch', { exact: true })).toBeVisible();
    await expect(detail.getByText('HEAD', { exact: true })).toBeVisible();
    await expect(detail.getByText('Upstream', { exact: true })).toBeVisible();
    await expect(detail.getByText('Worktree', { exact: true })).toBeVisible();
    await expect(detail).toContainText('feature/x');
    await expect(detail).toContainText('BETA-1');

    /*
     * S2/S3 remain observational: no mutating control may exist on the page.
     * Project rows are themselves buttons whose text reports worktree state, so
     * "clean" appears there as a status word — the check targets actual
     * controls, and matches whole words so a `Clean` action would still fail.
     */
    const controls = await page.locator('button:not(.project)').allInnerTexts();
    expect(controls.length).toBeGreaterThan(0);
    for (const label of controls) {
      expect(label.toLowerCase()).not.toMatch(
        /\b(commit|push|pull|stage|checkout|reset|clean|merge|delete|revert)\b/,
      );
    }

    await detail.getByRole('button', { name: 'Close detail' }).click();
    await expect(detail).toBeHidden();
  });

  test('Projects and its detail panel stay usable at phone width', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'mobile viewport only');

    await page.goto(braniac.baseUrl);
    await page.getByRole('button', { name: 'Projects' }).click();
    await expect(page.locator('.project').first()).toBeVisible({ timeout: 20_000 });

    const overflow = async () =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
    expect(await overflow()).toBeLessThanOrEqual(1);

    await page.locator('.project').first().click();
    await expect(page.locator('.detail')).toBeVisible();
    // The panel stacks below the list rather than overflowing sideways.
    expect(await overflow()).toBeLessThanOrEqual(1);

    await page.getByRole('button', { name: 'Activity' }).click();
    await expect(page.getByRole('region', { name: 'Activity' })).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(1);
  });
});

test.describe('project registry and selector', () => {
  let astral: FakeAstral;
  let braniac: Braniac;
  const PORT = 7435;

  test.beforeAll(async () => {
    astral = new FakeAstral({
      workspaces: twoRepositoryFixture(),
      defaultRoot: 'D:\\work\\alpha',
    });
    const endpoint = await astral.listen();
    braniac = new Braniac({
      port: PORT,
      astralEndpoint: endpoint,
      refreshIntervalMs: 1000,
      // "Ghost" is registered but no source can reach it.
      projects: [
        { root: 'D:\\work\\alpha', label: 'Alpha' },
        { root: 'D:\\work\\ghost', label: 'Ghost' },
      ],
    });
    await braniac.start();
    await waitForAdapterStatus(braniac, 'healthy');
  });

  test.afterAll(async () => {
    await braniac.stop();
    await astral.close();
  });

  test('lists a registered-but-unreachable repository instead of hiding it', async ({ page }) => {
    await page.goto(braniac.baseUrl);
    await page.getByRole('button', { name: 'Projects' }).click();

    const rows = page.locator('.project');
    await expect(rows).toHaveCount(3, { timeout: 25_000 });

    const ghost = rows.filter({ hasText: 'Ghost' });
    await expect(ghost).toBeVisible();
    await expect(ghost).toContainText('registered');
    await expect(ghost).toContainText('offline');
    // No invented Git state for something never read.
    await expect(ghost.locator('.project__branch')).toHaveText('—');

    // The registry says what it is, and does not claim to be governance.
    await expect(page.getByText(/not repository governance/i)).toBeVisible();
  });

  test('the registry label overrides the directory basename', async ({ page }) => {
    await page.goto(braniac.baseUrl);
    await page.getByRole('button', { name: 'Projects' }).click();
    await expect(page.locator('.project')).toHaveCount(3, { timeout: 25_000 });

    // "alpha" is registered as "Alpha"; "beta" is unregistered and keeps its
    // basename, which proves the label is applied per project.
    await expect(page.locator('.project').filter({ hasText: 'Alpha' })).toBeVisible();
    await expect(page.locator('.project').filter({ hasText: 'beta' })).toBeVisible();
  });

  test('selecting a project focuses the list and survives a reload', async ({ page }) => {
    await page.goto(braniac.baseUrl);
    await page.getByRole('button', { name: 'Projects' }).click();
    await expect(page.locator('.project')).toHaveCount(3, { timeout: 25_000 });

    const selector = page.getByLabel('Active project');
    await expect(selector).toBeVisible();
    await selector.selectOption({ label: 'beta' });

    await expect(page.locator('.project')).toHaveCount(1);
    await expect(page.locator('.project')).toContainText('beta');

    // The exact target identity is shown, and labelled as read-only.
    await expect(page.locator('.selector__target-id')).toContainText('prj_');
    await expect(page.locator('.selector__readonly')).toHaveText('read-only');

    // Selection is a preference, so it survives a reload.
    await page.reload();
    await page.getByRole('button', { name: 'Projects' }).click();
    await expect(page.locator('.project')).toHaveCount(1, { timeout: 25_000 });
    await expect(page.locator('.project')).toContainText('beta');

    await page.getByLabel('Active project').selectOption({ label: 'All projects' });
    await expect(page.locator('.project')).toHaveCount(3);
  });

  test('selecting a project exposes no mutating control', async ({ page }) => {
    await page.goto(braniac.baseUrl);
    await page.getByRole('button', { name: 'Projects' }).click();
    await expect(page.locator('.project')).toHaveCount(3, { timeout: 25_000 });
    await page.getByLabel('Active project').selectOption({ label: 'Alpha' });

    const controls = await page.locator('button:not(.project)').allInnerTexts();
    for (const label of controls) {
      expect(label.toLowerCase()).not.toMatch(
        /\b(commit|push|pull|stage|checkout|reset|clean|merge|delete|revert|apply|run)\b/,
      );
    }
    await page.getByLabel('Active project').selectOption({ label: 'All projects' });
  });

  test('registered projects survive the source going offline', async ({ page }) => {
    await page.goto(braniac.baseUrl);
    await page.getByRole('button', { name: 'Projects' }).click();
    await expect(page.locator('.project')).toHaveCount(3, { timeout: 25_000 });

    astral.down = true;
    await waitForAdapterStatus(braniac, 'offline');

    // Both registered projects remain listed; the unregistered one may drop to
    // offline but the registry is what guarantees Alpha and Ghost stay visible.
    await expect(page.locator('.project').filter({ hasText: 'Alpha' })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.locator('.project').filter({ hasText: 'Ghost' })).toBeVisible();
    await expect(page.locator('.tag--live')).toHaveCount(0);

    await expectMachineStillWorks(page);

    // The two layers must be distinguishable in the attention list: one adapter
    // item, and one repository item per registered project.
    await page.getByRole('button', { name: 'Overview' }).click();
    const attention = page.getByRole('region', { name: 'Attention' });
    await expect(attention.getByText('Astral Bridge adapter offline')).toBeVisible({
      timeout: 20_000,
    });
    await expect(attention.getByText('Alpha repository unreachable')).toBeVisible();
    await expect(attention.getByText('Ghost repository unreachable')).toBeVisible();
    // The two layers must never collapse into the same sentence.
    await expect(attention.getByText('Alpha adapter offline')).toHaveCount(0);
    await expect(attention.getByText('Astral Bridge repository unreachable')).toHaveCount(0);

    astral.down = false;
  });
});

test.describe('repository shapes in the browser', () => {
  let astral: FakeAstral;
  let braniac: Braniac;
  const PORT = 7436;

  test.beforeAll(async () => {
    astral = new FakeAstral({ workspaces: repositoryShapeFixture() });
    const endpoint = await astral.listen();
    braniac = new Braniac({ port: PORT, astralEndpoint: endpoint, refreshIntervalMs: 1000 });
    await braniac.start();
    await waitForAdapterStatus(braniac, 'healthy');
  });

  test.afterAll(async () => {
    await braniac.stop();
    await astral.close();
  });

  test('renders each shape truthfully rather than filling gaps', async ({ page }) => {
    await page.goto(braniac.baseUrl);
    await page.getByRole('button', { name: 'Projects' }).click();
    await expect(page.locator('.project')).toHaveCount(4, { timeout: 25_000 });

    // Detached HEAD is named, not shown as a missing branch.
    const detached = page.locator('.project').filter({ hasText: 'detached' });
    await expect(detached.locator('.project__detached')).toHaveText('detached HEAD');

    // No Git: no branch, and crucially not "clean".
    const nogit = page.locator('.project').filter({ hasText: 'nogit' });
    await expect(nogit.locator('.project__branch')).toHaveText('—');
    await expect(nogit).not.toContainText('clean');

    // No upstream: the row shows no divergence arrows at all.
    const noupstream = page.locator('.project').filter({ hasText: 'noupstream' });
    await expect(noupstream).toContainText('solo-branch');
    await expect(noupstream.locator('.project__delta')).toHaveCount(0);
  });

  test('a shape with no pointer reports no current work', async ({ page }) => {
    await page.goto(braniac.baseUrl);
    await page.getByRole('button', { name: 'Projects' }).click();
    await expect(page.locator('.project')).toHaveCount(4, { timeout: 25_000 });

    await page.locator('.project').filter({ hasText: 'nopointer' }).click();
    const detail = page.getByRole('complementary', { name: 'nopointer detail' });
    await expect(detail).toBeVisible();

    const work = detail.getByRole('region', { name: 'Current work' });
    await expect(work.getByText('Specification')).toBeVisible();
    // Every current-work field is an explicit dash, not a guess.
    await expect(work.locator('.detail__value--empty')).toHaveCount(4);
    await expect(detail.getByText('main', { exact: true })).toBeVisible();
  });
});

test.describe('project source absent entirely', () => {
  let braniac: Braniac;
  const PORT = 7432;

  test.beforeAll(async () => {
    // Nothing is listening on the configured endpoint at any point.
    braniac = new Braniac({ port: PORT, astralEndpoint: 'http://127.0.0.1:9', requestTimeoutMs: 2000 });
    await braniac.start();
  });

  test.afterAll(async () => {
    await braniac.stop();
  });

  test('boots and stays healthy with the optional adapter unavailable', async ({ page }) => {
    const health = (await (await fetch(`${braniac.baseUrl}/api/health`)).json()) as {
      status: string;
    };
    expect(health.status).toBe('healthy');

    await page.goto(braniac.baseUrl);
    await expect(page.getByRole('region', { name: 'Attention' })).toBeVisible();
    await expectMachineStillWorks(page);
  });

  test('Projects explains the absence instead of showing a blank card', async ({ page }) => {
    await page.goto(braniac.baseUrl);
    await page.getByRole('button', { name: 'Projects' }).click();

    const panel = page.getByRole('region', { name: 'Repositories' });
    await expect(panel).toBeVisible();
    await expect(panel.locator('.empty')).not.toBeEmpty();
    await expect(page.locator('.project')).toHaveCount(0);
  });

  test('an offline optional adapter is a warning, never critical', async ({ page }) => {
    await waitForAdapterStatus(braniac, 'offline');
    await page.goto(braniac.baseUrl);

    const attention = page.getByRole('region', { name: 'Attention' });
    /*
     * "adapter" is required in the wording. The adapter and a repository can
     * share a name, and without the distinction an unreachable repository reads
     * as though the Braniac runtime itself had disconnected.
     */
    await expect(attention.getByText('Astral Bridge adapter offline')).toBeVisible({
      timeout: 20_000,
    });
    // Braniac itself must not present as broken because an optional source is.
    await expect(attention.locator('.attention__item--critical')).toHaveCount(0);
    await expect(
      page.getByRole('region', { name: 'Braniac runtime' }).getByText('healthy'),
    ).toBeVisible();
  });
});

test.describe('project source disabled', () => {
  let braniac: Braniac;
  const PORT = 7433;

  test.beforeAll(async () => {
    braniac = new Braniac({ port: PORT, astralEndpoint: null, astralEnabled: false });
    await braniac.start();
  });

  test.afterAll(async () => {
    await braniac.stop();
  });

  test('shows a stable disabled state and raises nothing', async ({ page }) => {
    const adapter = await braniac.adapter('astral');
    expect(adapter?.status).toBe('disabled');
    expect(adapter?.detail).toContain('Disabled in configuration');

    await page.goto(braniac.baseUrl);
    await page.getByRole('button', { name: 'Projects' }).click();
    await expect(page.getByRole('region', { name: 'Repositories' }).locator('.empty')).toContainText(
      'No project source is enabled',
    );

    // A deliberately disabled adapter is not a problem to report.
    await expect(page.getByText('Astral Bridge offline')).toHaveCount(0);
    await expectMachineStillWorks(page);
  });
});
