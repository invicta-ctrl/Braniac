import { expect, test, type Page } from '@playwright/test';

/**
 * Projects and Activity against a real build.
 *
 * The Playwright web server runs Braniac with its normal configuration, so
 * whether repositories appear depends on a live project source. Each test
 * states which case it is asserting rather than assuming one.
 */

/**
 * Whether a project source reported anything.
 *
 * The first sweep can take a few seconds, so this waits for a real answer
 * instead of sampling once and racing the adapter.
 */
async function hasProjects(page: Page): Promise<boolean> {
  await page.locator('.project, .empty').first().waitFor({ state: 'visible', timeout: 25_000 });
  try {
    await page.locator('.project').first().waitFor({ state: 'visible', timeout: 20_000 });
    return true;
  } catch {
    return false;
  }
}

test('Projects renders repositories or an honest empty state', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.goto('/');
  await page.getByRole('button', { name: 'Projects' }).click();
  await expect(page.getByRole('region', { name: 'Repositories' })).toBeVisible();

  if (await hasProjects(page)) {
    const first = page.locator('.project').first();
    // A real row shows a branch and a status, never a placeholder.
    await expect(first.locator('.project__name')).not.toBeEmpty();
    await expect(first.locator('.project__status')).not.toBeEmpty();
    await expect(first.locator('.project__branch')).not.toBeEmpty();
  } else {
    // With no source, the panel must say why rather than look broken.
    await expect(page.locator('.empty')).toBeVisible();
    await expect(page.locator('.empty')).not.toBeEmpty();
  }

  expect(pageErrors).toEqual([]);
});

test('a project row opens a read-only detail panel', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Projects' }).click();
  test.skip(!(await hasProjects(page)), 'no project source is reporting repositories');

  const first = page.locator('.project').first();
  const name = (await first.locator('.project__name').innerText()).trim();
  await first.click();

  const detail = page.getByRole('complementary', { name: `${name} detail` });
  await expect(detail).toBeVisible();
  // Exact matches: "HEAD" would otherwise also match "Ahead / behind".
  await expect(detail.getByText('Repository', { exact: true })).toBeVisible();
  await expect(detail.getByText('Branch', { exact: true })).toBeVisible();
  await expect(detail.getByText('HEAD', { exact: true })).toBeVisible();
  await expect(detail.getByText('Worktree', { exact: true })).toBeVisible();

  // S2 is observational: no mutating control may exist anywhere on the page.
  const buttons = await page.locator('button').allInnerTexts();
  for (const label of buttons) {
    expect(label.toLowerCase()).not.toMatch(
      /commit|push|pull|stage|checkout|reset|clean|merge|delete|revert/,
    );
  }

  await detail.getByRole('button', { name: 'Close detail' }).click();
  await expect(detail).toBeHidden();
});

test('Activity lists real transitions and filters them', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Activity' }).click();

  const panel = page.getByRole('region', { name: 'Activity' });
  await expect(panel).toBeVisible();

  // Braniac always records its own start, so there is at least one real row.
  const rows = panel.locator('.activity__row');
  await expect(rows.first()).toBeVisible();
  expect(await rows.count()).toBeGreaterThan(0);

  // The log grows live, so assert filter semantics rather than exact counts:
  // a filtered view is never larger than the unfiltered one at the same moment.
  await panel.getByRole('button', { name: 'System' }).click();
  await expect(panel.getByRole('button', { name: 'System' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const systemRows = await rows.count();
  expect(systemRows).toBeGreaterThan(0);

  await panel.getByRole('button', { name: 'All' }).click();
  await expect(panel.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
  expect(await rows.count()).toBeGreaterThanOrEqual(systemRows);
});

test('Overview surfaces project and adapter state', async ({ page }) => {
  await page.goto('/');

  const adapters = page.getByRole('region', { name: 'Adapters' });
  await expect(adapters.getByText('Astral Bridge').first()).toBeVisible();

  const projects = page.getByRole('region', { name: 'Projects' });
  await expect(projects).toBeVisible();
});

test('S1 machine telemetry is unaffected by the project source', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Machine' }).click();

  await expect(page.getByRole('region', { name: 'Processor' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Memory', exact: true })).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Memory', exact: true }).getByText(/\d+(\.\d+)? [KMGT]B/).first(),
  ).toBeVisible();
  await expect(page.getByRole('status').first()).toContainText('live');
});

test('Projects stays usable at phone width', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'mobile viewport only');

  await page.goto('/');
  await page.getByRole('button', { name: 'Projects' }).click();
  await expect(page.getByRole('region', { name: 'Repositories' })).toBeVisible();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);

  if (await hasProjects(page)) {
    await page.locator('.project').first().click();
    await expect(page.locator('.detail')).toBeVisible();

    // The detail panel stacks below the list rather than overflowing sideways.
    const stackedOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(stackedOverflow).toBeLessThanOrEqual(1);
  }

  await page.getByRole('button', { name: 'Activity' }).click();
  await expect(page.getByRole('region', { name: 'Activity' })).toBeVisible();
});
