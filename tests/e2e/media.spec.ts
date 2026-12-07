/**
 * Images in a real browser: the media library page, and adding images to a
 * page from the "/" menu or by pasting. Runs signed in (see auth.setup.ts).
 */
import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';

let count = 0;
const unique = (): string => `${Date.now().toString(36)}${String(++count)}`;

const png = (color: string, width = 120, height = 80) =>
  sharp({ create: { width, height, channels: 3, background: color } })
    .png()
    .toBuffer();

async function newPage(page: Page, title: string): Promise<void> {
  await page.goto('/admin/spaces/new');
  await page.getByLabel('Name').fill(`Images ${unique()}`);
  await page.getByRole('button', { name: 'Create space' }).click();
  await page.getByLabel('Page title').fill(title);
  await page.getByRole('button', { name: 'Create page' }).click();
  await expect(page).toHaveURL(/\/admin\/pages\/\d+\/edit$/);
}

test('upload, describe, copy and delete images in the library', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const name = `library-${unique()}.png`;
  await page.goto('/admin/media');
  await page.getByLabel('Choose images').setInputFiles({
    name,
    mimeType: 'image/png',
    buffer: await png('#0f6e74'),
  });
  await page.getByRole('button', { name: 'Upload', exact: true }).click();

  const card = page.locator('.media-card', { hasText: name });
  await expect(card).toBeVisible();
  await expect(card).toContainText('120 × 80');

  // A file that isn't an image is explained, and nothing else stops.
  await page.getByLabel('Choose images').setInputFiles({
    name: 'notes.png',
    mimeType: 'image/png',
    buffer: Buffer.from('just text'),
  });
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await expect(page.locator('.media-upload__failed')).toContainText(
    "isn't a PNG, JPEG, WebP or GIF",
  );

  await card.getByLabel('Alt text').fill('Teal rectangle');
  await card.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.flash')).toHaveText('Alt text saved');
  await expect(card.locator('img')).toHaveAttribute('alt', 'Teal rectangle');

  await card.getByRole('button', { name: 'Copy link' }).click();
  await expect(card.getByRole('button', { name: 'Link copied' })).toBeVisible();
  const copied = String(await page.evaluate('navigator.clipboard.readText()'));
  expect(copied).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/media\/[a-f0-9]{24}\.png$/);

  await card.getByRole('link', { name: 'Delete' }).click();
  await expect(page.getByText('No page uses this image.')).toBeVisible();
  await page.getByRole('button', { name: 'Delete image' }).click();
  await expect(page.locator('.flash')).toHaveText('Image deleted');
  await expect(page.locator('.media-card', { hasText: name })).toHaveCount(0);
});

test('add images to a page from the "/" menu and by pasting', async ({ page }) => {
  await newPage(page, 'Network diagram');
  const content = page.locator('.ProseMirror');
  await content.click();
  await page.keyboard.type('/image');
  await page.keyboard.press('Enter');

  const dialog = page.getByRole('dialog', { name: 'Add an image' });
  await expect(dialog).toBeVisible();
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'diagram.png',
    mimeType: 'image/png',
    buffer: await png('#b42318'),
  });
  await expect(dialog).toBeHidden();
  const first = content.locator('img').first();
  await expect(first).toHaveAttribute('src', /^\/media\/[a-f0-9]{24}\.png$/);

  // Describe it in the block bar.
  await first.click();
  await page.getByLabel('Alt text').fill('Two routers');

  // Paste a screenshot at the end.
  await content.press('ControlOrMeta+End');
  const pasted = (await png('#5cc8cf', 60, 40)).toString('base64');
  await page.evaluate(`(() => {
    const bytes = Uint8Array.from(atob('${pasted}'), (c) => c.charCodeAt(0));
    const data = new DataTransfer();
    data.items.add(new File([bytes], 'screenshot.png', { type: 'image/png' }));
    document.querySelector('.ProseMirror').dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  })()`);
  await expect(content.locator('img')).toHaveCount(2);
  await expect(page.locator('[data-notice]')).toContainText('Image added');

  // The library already offers the uploaded image the next time. (Alt text
  // typed in the editor belongs to this page; the library keeps its own.)
  await content.press('ControlOrMeta+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/image');
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('button', { name: 'diagram.png' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await expect(page.locator('[data-save-status]')).toHaveText('Saved');
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.locator('[data-publish]')).toHaveText('Published');
  await page.goto((await page.locator('[data-view]').getAttribute('href')) ?? '/');
  const images = page.locator('.content img');
  await expect(images).toHaveCount(2);
  await expect(images.first()).toHaveAttribute('alt', 'Two routers');
  await expect(images.first()).toHaveAttribute('width', '120');
  // Served from this site, so the browser actually draws it.
  await images.first().scrollIntoViewIfNeeded();
  await expect
    .poll(() => page.evaluate("document.querySelector('.content img').naturalWidth"))
    .toBe(120);
});
