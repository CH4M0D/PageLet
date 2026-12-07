/**
 * Users and Appearance in a real browser: an invite link from creation to a
 * signed-in new account, and the Appearance screen's live preview. Runs
 * signed in as the owner (see auth.setup.ts).
 *
 * The preview test doesn't save, so the shared test site keeps its look.
 */
import { expect, test } from '@playwright/test';

test('an invite link signs the new person in', async ({ page, browser }) => {
  await page.goto('/admin/users');
  await page.getByLabel('Role').selectOption('editor');
  await page.getByRole('button', { name: 'Create invite' }).click();
  await expect(page.getByRole('heading', { name: 'Invite created' })).toBeVisible();
  const link = await page.getByLabel('Link').inputValue();
  expect(link).toMatch(/\/admin\/invite\?token=/);
  await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible();

  // A different browser, with nobody signed in.
  const guest = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const tab = await guest.newPage();
  await tab.goto(link);
  await expect(tab.getByText('invited as Editor')).toBeVisible();
  const email = `grace-${Date.now().toString(36)}@example.com`;
  await tab.getByLabel('Your name').fill('Grace');
  await tab.getByLabel('Email').fill(email);
  await tab.getByLabel('Password', { exact: true }).fill('a long enough password');
  await tab.getByLabel('Type it again').fill('a long enough password');
  await tab.getByRole('button', { name: 'Create my account' }).click();
  await expect(tab).toHaveURL(/\/admin$/);
  await expect(tab.getByText('Your account is ready')).toBeVisible();
  // Editors don't get the Users section.
  await expect(tab.getByRole('link', { name: 'Users' })).toHaveCount(0);
  await guest.close();

  await page.goto('/admin/users');
  await expect(page.getByText(email)).toBeVisible();
});

test('the appearance preview follows the form without saving', async ({ page }) => {
  await page.goto('/admin/appearance');
  const frame = page.frameLocator('[data-preview-frame]');
  await expect(frame.locator('h1')).toBeVisible();

  await page.getByLabel('Site name').fill('Preview Only Name');
  await expect(frame.locator('h1')).toHaveText('Preview Only Name');
  await expect(page.getByText('Changes not saved yet')).toBeVisible();

  // A colour too light to read gets a darker version, and says so.
  await page.locator('input[type="color"]').fill('#ffee00');
  await expect(page.getByText(/adjusted|darker/i).first()).toBeVisible();

  await page.getByRole('button', { name: 'Dark' }).click();
  await expect(frame.locator('html')).toHaveAttribute('data-theme', 'dark');

  await page.getByLabel('Classic').check();
  await expect(frame.locator('link[href*="fonts-classic"], link[href*="classic-"]')).toHaveCount(1);

  // Nothing saved: the real site is unchanged.
  await page.goto('/');
  await expect(page.locator('h1')).not.toHaveText('Preview Only Name');
});
