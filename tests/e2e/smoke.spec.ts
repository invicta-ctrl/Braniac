import { expect, test } from '@playwright/test';

/**
 * Browser smoke against a real Braniac build showing this machine's telemetry.
 *
 * The live-update check is the important one: it asserts that a value changes
 * without any navigation or reload, which is only possible if SSE is actually
 * delivering new samples.
 */

test('Overview renders real machine state', async ({ page }) => {
  await page.goto('/');

  const attention = page.getByRole('region', { name: 'Attention' });
  await expect(attention).toBeVisible();

  const load = page.getByRole('region', { name: 'Load' });
  await expect(load.getByText('Physical memory')).toBeVisible();

  // A real byte readout, e.g. "12.4 GB / 31.4 GB" — never a placeholder.
  await expect(load.getByText(/\d+(\.\d+)? [KMGT]B \/ \d+(\.\d+)? [KMGT]B/).first()).toBeVisible();

  const runtime = page.getByRole('region', { name: 'Braniac runtime' });
  await expect(runtime.getByText(/pid \d+/)).toBeVisible();

  await expect(page.getByRole('status').first()).toContainText('live');
});

test('telemetry updates without a page reload', async ({ page }) => {
  await page.goto('/');

  const sampled = page.locator('.topbar__item', { hasText: 'Sampled' });
  await expect(sampled).toBeVisible();

  // The stream indicator's "last frame" readout only advances when a new SSE
  // frame arrives; capture the sample counter instead for a monotonic check.
  await page.getByRole('button', { name: 'Overview' }).click();
  const counter = page
    .getByRole('region', { name: 'Braniac runtime' })
    .locator('.metric', { hasText: 'Samples taken' })
    .locator('.metric__value');

  const initial = Number(await counter.innerText());
  expect(initial).toBeGreaterThan(0);

  await expect
    .poll(async () => Number(await counter.innerText()), { timeout: 20_000, intervals: [500] })
    .toBeGreaterThan(initial);

  // Confirm the page was never reloaded during the wait.
  const navigations = await page.evaluate(() => performance.getEntriesByType('navigation').length);
  expect(navigations).toBe(1);
});

test('metric bars render the value they report', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Load' })).toBeVisible();

  const bars = await page.$$eval('.bar', (tracks) =>
    tracks.map((track) => {
      const fill = track.querySelector('.bar__fill') as HTMLElement;
      const style = getComputedStyle(fill);
      return {
        label: track.getAttribute('aria-label'),
        ariaNow: Number(track.getAttribute('aria-valuenow')),
        ariaMin: track.getAttribute('aria-valuemin'),
        ariaMax: track.getAttribute('aria-valuemax'),
        trackWidth: track.getBoundingClientRect().width,
        fillWidth: fill.getBoundingClientRect().width,
        transformOrigin: style.transformOrigin,
        // Layout-affecting properties must stay off the transition list.
        transitionProperty: style.transitionProperty,
      };
    }),
  );

  expect(bars.length).toBeGreaterThan(0);

  for (const bar of bars) {
    expect(bar.ariaMin, bar.label ?? '').toBe('0');
    expect(bar.ariaMax, bar.label ?? '').toBe('100');
    expect(bar.ariaNow).toBeGreaterThanOrEqual(0);
    expect(bar.ariaNow).toBeLessThanOrEqual(100);

    // Never wider than its track, and anchored to the left edge.
    expect(bar.fillWidth).toBeLessThanOrEqual(bar.trackWidth + 1);
    expect(bar.transformOrigin.startsWith('0px')).toBe(true);

    // Regression: animating width relaid out the row on every sample.
    expect(bar.transitionProperty).not.toContain('width');
    expect(bar.transitionProperty).toContain('transform');
  }

  /*
   * The drawn fill must match the announced value. Polled rather than compared
   * once: the fill eases over ~320ms, and telemetry updates every 2s, so a
   * single snapshot can legitimately catch the bar mid-transition toward a
   * value the DOM already reports.
   */
  await expect
    .poll(
      async () =>
        page.$$eval('.bar', (tracks) =>
          tracks.every((track) => {
            const fill = track.querySelector('.bar__fill') as HTMLElement;
            const aria = Number(track.getAttribute('aria-valuenow'));
            const trackWidth = track.getBoundingClientRect().width;
            if (trackWidth === 0) return false;
            const rendered = (fill.getBoundingClientRect().width / trackWidth) * 100;
            return Math.abs(rendered - aria) < 2;
          }),
        ),
      { timeout: 10_000, intervals: [200] },
    )
    .toBe(true);
});

test('Machine view shows real processes and host detail', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Machine' }).click();

  await expect(page.getByRole('region', { name: 'Processor' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Memory', exact: true })).toBeVisible();

  const processes = page.getByRole('region', { name: 'Top memory consumers' });
  await expect(processes).toBeVisible();

  const rows = processes.locator('tbody tr');
  await expect(rows.first()).toBeVisible();
  expect(await rows.count()).toBeGreaterThan(0);

  // Redaction holds in the rendered output: no paths, no arguments.
  const table = await processes.innerText();
  expect(table).not.toMatch(/[A-Za-z]:\\/);
  expect(table).not.toContain('--');

  const host = page.getByRole('region', { name: 'Host' });
  await expect(host.getByText(/win32|linux|darwin/)).toBeVisible();
});

test('Settings shows the effective local configuration without secrets', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();

  const binding = page.getByRole('region', { name: 'Runtime binding' });
  await expect(binding.getByText('127.0.0.1')).toBeVisible();
  await expect(binding.getByText('loopback only')).toBeVisible();

  const body = (await page.locator('body').innerText()).toLowerCase();
  for (const forbidden of ['secret', 'password', 'api key', 'bearer ']) {
    expect(body).not.toContain(forbidden);
  }
});

test('unimplemented adapters are labelled truthfully', async ({ page }) => {
  await page.goto('/');
  const adapters = page.getByRole('region', { name: 'Adapters' });
  // "Astral Bridge" appears both as the adapter label and inside its detail.
  await expect(adapters.getByText('Astral Bridge').first()).toBeVisible();
  await expect(adapters.getByText('Disabled in configuration').first()).toBeVisible();
});

test('an unreachable backend renders an error state instead of crashing', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  // Block the stream before the first navigation so the app never connects.
  await page.route('**/api/events', (route) => route.abort());
  await page.goto('/');

  await expect(page.getByRole('region', { name: 'Connection state' })).toBeVisible();
  await expect(page.getByRole('status').first()).toContainText('reconnecting');
  await expect(page.locator('body')).toContainText('Cannot reach the Braniac backend');

  expect(pageErrors).toEqual([]);
});

test('the phone-sized layout stays usable', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'mobile viewport only');

  await page.goto('/');

  const shell = page.locator('.shell');
  await expect(shell).toBeVisible();

  // No horizontal overflow: the console must not require sideways scrolling.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);

  // The navigation collapses to a bottom tab bar and still works.
  const machineTab = page.getByRole('button', { name: 'Machine' });
  await expect(machineTab).toBeVisible();
  await machineTab.click();
  await expect(page.getByRole('region', { name: 'Processor' })).toBeVisible();

  await expect(page.getByRole('region', { name: 'Top memory consumers' })).toBeVisible();
});
