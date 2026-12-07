/**
 * Scheduling, preview and history in a real browser. Runs signed in (see
 * auth.setup.ts).
 */
import { expect, test, type Page } from '@playwright/test';

let spaces = 0;

async function newPage(page: Page, title: string): Promise<void> {
  await page.goto('/admin/spaces/new');
  await page.getByLabel('Name').fill(`Flow ${Date.now().toString(36)}${String(++spaces)}`);
  await page.getByRole('button', { name: 'Create space' }).click();
  await page.getByLabel('Page title').fill(title);
  await page.getByRole('button', { name: 'Create page' }).click();
  await expect(page).toHaveURL(/\/admin\/pages\/\d+\/edit$/);
}

const content = (page: Page) => page.locator('.ProseMirror');
const saveStatus = (page: Page) => page.locator('[data-save-status]');
const stateLabel = (page: Page) => page.locator('[data-state-label]');

/** "2026-12-08T09:00" for a moment `days` from now, in the browser's time zone. */
const localInput = (page: Page, days: number) =>
  page.evaluate<string>(
    `(() => { const d = new Date(Date.now() + ${String(days)} * 86400000); d.setHours(9, 0, 0, 0);
      const p = (n) => String(n).padStart(2, '0');
      return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T09:00'; })()`,
  );

test('schedule a draft, change the time, then cancel', async ({ page }) => {
  await newPage(page, 'Launch notes');
  await content(page).click();
  await page.keyboard.type('Big news soon');
  await expect(saveStatus(page)).toHaveText('Saved');

  await page.getByRole('button', { name: 'Schedule…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Schedule this page' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Time zone:');
  await dialog.getByLabel('Go live on').fill(await localInput(page, 2));
  await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();

  await expect(dialog).toBeHidden();
  await expect(stateLabel(page)).toHaveText(/^Scheduled · /);
  await expect(page.locator('[data-notice]')).toContainText('Scheduled. The page goes live on');
  // Not live yet: nothing to view, and publishing would mean "now".
  await expect(page.getByRole('link', { name: 'View on site' })).toBeHidden();
  await expect(page.locator('[data-publish]')).toHaveText('Publish now');

  // The dialog opens on the chosen time.
  await page.getByRole('button', { name: 'Change time…' }).click();
  await expect(dialog.getByLabel('Go live on')).toHaveValue(await localInput(page, 2));
  await dialog.getByLabel('Go live on').fill(await localInput(page, 3));
  await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole('button', { name: 'Cancel schedule' }).click();
  await expect(stateLabel(page)).toHaveText('Draft');
  await expect(page.locator('[data-notice]')).toContainText('Schedule cancelled');
  await expect(page.getByRole('button', { name: 'Schedule…' })).toBeVisible();
});

test('a live page offers "Publish changes", not scheduling', async ({ page }) => {
  await newPage(page, 'Already out');
  await content(page).click();
  await page.keyboard.type('Live text');
  await expect(saveStatus(page)).toHaveText('Saved');
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(stateLabel(page)).toHaveText('Published');
  await expect(page.getByRole('button', { name: /Schedule/ })).toBeHidden();
});

test('preview opens the saved draft in a new tab', async ({ page, context }) => {
  await newPage(page, 'Preview me');
  await content(page).click();
  await page.keyboard.type('Words only the preview shows');

  // Clicked before autosave ran: the preview saves first.
  const [tab] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('link', { name: 'Preview' }).click(),
  ]);
  await expect(tab).toHaveURL(/\/admin\/pages\/\d+\/preview$/);
  await expect(tab.locator('.preview-banner')).toContainText('Preview.');
  await expect(tab.locator('.content')).toContainText('Words only the preview shows');
  await expect(tab.locator('h1')).toHaveText('Preview me');
});

test('restore an older version from the history', async ({ page }) => {
  await newPage(page, 'Versions');
  await content(page).click();
  await page.keyboard.type('Version one');
  await expect(saveStatus(page)).toHaveText('Saved');
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(stateLabel(page)).toHaveText('Published');

  await content(page).click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Version two');
  await expect(saveStatus(page)).toHaveText('Saved');
  await page.getByRole('button', { name: 'Publish changes' }).click();
  await expect(page.locator('[data-publish]')).toHaveText('Published');

  await page.getByText('More', { exact: true }).click();
  await page.getByRole('link', { name: 'History' }).click();
  const versions = page.locator('.history__item');
  await expect(versions).toHaveCount(2);
  await expect(versions.first()).toContainText('Live');
  await versions.last().getByRole('link').click();
  await expect(page.locator('.preview-frame')).toContainText('Version one');
  await page.getByRole('button', { name: 'Restore to draft' }).click();

  await expect(page).toHaveURL(/\/edit$/);
  await expect(page.getByText('Version restored to the draft')).toBeVisible();
  await expect(content(page)).toHaveText('Version one');
  await expect(stateLabel(page)).toHaveText('Unpublished changes');
});
