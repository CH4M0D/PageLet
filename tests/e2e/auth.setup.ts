/**
 * Signs in once and saves the session for the other browser tests, so they
 * don't each sign in (and trip the sign-in rate limit when run repeatedly).
 */
import { expect, test as setup } from '@playwright/test';
import { E2E_AUTH_FILE, E2E_USER } from './fixtures.js';

setup('sign in', async ({ page }) => {
  await page.goto('/admin/login');
  await page.getByLabel('Email').fill(E2E_USER.email);
  await page.getByLabel('Password', { exact: true }).fill(E2E_USER.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.context().storageState({ path: E2E_AUTH_FILE });
});
