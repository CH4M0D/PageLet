/**
 * Video blocks in a real browser: added from the "/" menu or by pasting a
 * link, then on the published page nothing loads from YouTube until the
 * reader presses play. The e2e server answers video lookups itself (see
 * server.ts), and the player request is intercepted here, so no test touches
 * the real YouTube.
 */
import { expect, test, type Page } from '@playwright/test';
import { E2E_VIDEO } from './fixtures.js';

const LINK = `https://youtu.be/${E2E_VIDEO.id}`;

async function newPage(page: Page, name: string): Promise<void> {
  await page.goto('/admin/spaces/new');
  await page.getByLabel('Name').fill(`${name} ${Date.now().toString(36)}`);
  await page.getByRole('button', { name: 'Create space' }).click();
  await page.getByLabel('Page title').fill(name);
  await page.getByRole('button', { name: 'Create page' }).click();
  await expect(page).toHaveURL(/\/admin\/pages\/\d+\/edit$/);
}

test('a video from the "/" menu plays only when the reader asks', async ({ page, browser }) => {
  await newPage(page, 'Video tour');
  await page.locator('.ProseMirror').click();
  await page.keyboard.type('/video');
  await page.keyboard.press('Enter');
  const linkBox = page.getByLabel('Video link');
  await expect(linkBox).toBeFocused();
  await linkBox.fill(LINK);
  await page.getByRole('button', { name: 'Add video' }).click();

  await expect(page.getByLabel('Video title')).toHaveValue(E2E_VIDEO.title);
  await expect(page.locator('.video-block__thumb')).toHaveAttribute('src', /^\/media\//);
  await expect(page.locator('[data-save-status]')).toHaveText('Saved');
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.locator('[data-publish]')).toHaveText('Published');
  const href = (await page.locator('[data-view]').getAttribute('href')) ?? '/';

  // A reader, signed out, watching every request the page makes.
  const guest = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const tab = await guest.newPage();
  const outside: string[] = [];
  tab.on('request', (request) => {
    if (!request.url().startsWith('http://127.0.0.1')) outside.push(request.url());
  });
  await tab.route('https://www.youtube-nocookie.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<p>player</p>' }),
  );
  await tab.goto(href);
  const video = tab.locator('.content .video');
  await expect(video.locator('img.video__thumb')).toBeVisible();
  await expect(video).toContainText(E2E_VIDEO.title);
  await expect(video).toContainText('Plays from YouTube');
  expect(outside).toEqual([]);

  await tab.getByRole('link', { name: `Play video: ${E2E_VIDEO.title}` }).click();
  const player = video.locator('iframe');
  await expect(player).toHaveAttribute(
    'src',
    `https://www.youtube-nocookie.com/embed/${E2E_VIDEO.id}?autoplay=1`,
  );
  await expect(tab.frameLocator('.content .video iframe').locator('p')).toHaveText('player');
  await guest.close();
});

test('pasting a video link on an empty line adds a video', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await newPage(page, 'Pasted video');
  await page.locator('.ProseMirror').click();
  // A string, run in the page: the test code itself has no DOM types.
  await page.evaluate(`navigator.clipboard.writeText(${JSON.stringify(LINK)})`);
  await page.keyboard.press('ControlOrMeta+V');
  await expect(page.getByLabel('Video title')).toHaveValue(E2E_VIDEO.title);
  await expect(page.locator('.ProseMirror p', { hasText: 'youtu.be' })).toHaveCount(0);
});

test('a link the editor cannot use says why', async ({ page }) => {
  await newPage(page, 'Bad video');
  await page.locator('.ProseMirror').click();
  await page.keyboard.type('/video');
  await page.keyboard.press('Enter');
  await page.getByLabel('Video link').fill('https://example.com/clip.mp4');
  await page.getByRole('button', { name: 'Add video' }).click();
  await expect(page.getByText("That isn't a YouTube or Vimeo video link.")).toBeVisible();
});
