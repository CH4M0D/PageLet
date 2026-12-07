/**
 * The public site in a real browser: Ctrl+K search, the table of contents
 * and its margin thread, code copy buttons, the theme button and the phone
 * drawer. Runs signed in (see auth.setup.ts); pages are created in the editor.
 */
import { expect, test, type Page } from '@playwright/test';

let count = 0;

/** A word no other test page contains, so search finds exactly this page. */
const uniqueWord = (): string => `zq${Date.now().toString(36)}${String(++count)}`;

const LONG_TEXT = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. '.repeat(40);

/** Creates and publishes a page with two sections and a code block; returns its URL. */
async function publishedPage(page: Page, word: string): Promise<string> {
  await page.goto('/admin/spaces/new');
  await page.getByLabel('Name').fill(`Space ${word}`);
  await page.getByRole('button', { name: 'Create space' }).click();
  await page.getByLabel('Page title').fill(`Guide ${word}`);
  await page.getByRole('button', { name: 'Create page' }).click();
  await expect(page).toHaveURL(/\/admin\/pages\/\d+\/edit$/);

  const content = page.locator('.ProseMirror');
  await content.click();
  await page.keyboard.type(`Intro about ${word}.`);
  await page.keyboard.press('Enter');
  await page.keyboard.type('## First section');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText(LONG_TEXT);
  await page.keyboard.press('Enter');
  await page.keyboard.type('## Second section');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText(LONG_TEXT);
  await page.keyboard.press('Enter');
  await page.keyboard.type('/code');
  await page.keyboard.press('Enter');
  await page.keyboard.type('echo copied');

  await expect(page.locator('[data-save-status]')).toHaveText('Saved');
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.locator('[data-publish]')).toHaveText('Published');
  return (await page.locator('[data-view]').getAttribute('href')) ?? '/';
}

test('Ctrl+K finds a page and Enter opens it', async ({ page }) => {
  const word = uniqueWord();
  const url = await publishedPage(page, word);
  await page.goto('/');

  await page.keyboard.press('ControlOrMeta+k');
  const dialog = page.locator('[data-search-dialog]');
  await expect(dialog).toBeVisible();
  await page.keyboard.type(word);
  const option = dialog.getByRole('option');
  await expect(option).toHaveCount(1);
  await expect(option).toHaveAttribute('aria-selected', 'true');
  await expect(option.locator('mark')).toHaveText(word);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(url);

  // Nothing found: Enter opens the full results page instead.
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('nothingmatchesthis');
  await expect(dialog.locator('[data-search-status]')).toContainText('Nothing found');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/search\?q=nothingmatchesthis$/);

  // Esc closes the box at once, even with words typed in it.
  await page.keyboard.press('ControlOrMeta+k');
  await expect(dialog).toBeVisible();
  await page.keyboard.type('perm');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('table of contents follows the reader, and code can be copied', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(await publishedPage(page, uniqueWord()));

  const toc = page.locator('[data-toc]');
  await expect(toc).toBeVisible();
  await page.getByRole('heading', { name: 'Second section' }).scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 200);
  await expect(toc.getByRole('link', { name: 'Second section' })).toHaveAttribute(
    'aria-current',
    'true',
  );
  await expect(toc.locator('[data-toc-thread]')).toBeVisible();

  await page.getByRole('button', { name: 'Copy code' }).click();
  await expect(page.locator('[data-toast]')).toHaveText('Copied');
  expect(await page.evaluate('navigator.clipboard.readText()')).toBe('echo copied');
});

/** The theme on screen: the forced one, or else the device's. */
const SHOWN_THEME = `document.documentElement.dataset.theme ||
  (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')`;

test('every click on the theme button switches light and dark, and it is remembered', async ({
  page,
}) => {
  // A device in dark mode: the case where a three-way toggle seemed to skip clicks.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  const button = page.locator('[data-theme-toggle]');
  const html = page.locator('html');
  await expect(button).toBeVisible();
  await expect(button).toHaveAttribute('title', 'Switch to light theme');

  for (const expected of ['light', 'dark', 'light', 'dark']) {
    await button.click();
    expect(await page.evaluate(SHOWN_THEME)).toBe(expected);
  }
  // Back to the device's own theme: follow the device again.
  await expect(html).not.toHaveAttribute('data-theme', /./);

  await button.click();
  await expect(html).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'light');
  await expect(button).toHaveAttribute('title', 'Switch to dark theme');
});

test('on a 360px phone the page tree is a drawer and nothing scrolls sideways', async ({
  page,
}) => {
  const url = await publishedPage(page, uniqueWord());
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(url);

  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  const sidebar = page.locator('#sidebar');
  await expect(menu).toBeVisible();
  await expect(sidebar).toBeHidden();
  expect(await page.evaluate('document.documentElement.scrollWidth')).toBeLessThanOrEqual(360);

  await menu.click();
  await expect(sidebar).toBeVisible();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(sidebar).toBeHidden();
  await expect(menu).toBeFocused();

  // The "On this page" list folds up above the article.
  const onThisPage = page.locator('.toc-mobile');
  await expect(onThisPage).toBeVisible();
  await onThisPage.locator('summary').click();
  await expect(onThisPage.getByRole('link', { name: 'Second section' })).toBeVisible();
});
