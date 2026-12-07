/**
 * The block editor in a real browser: writing, the "/" menu, the block bar,
 * formatting, autosave, publishing, and the guard against overwriting
 * changes made in another tab. Runs signed in (see auth.setup.ts).
 */
import { expect, test, type Page } from '@playwright/test';

let spaces = 0;

/** Creates a space and a page in it; resolves once the editor is open. */
async function newPage(page: Page, title: string): Promise<void> {
  await page.goto('/admin/spaces/new');
  await page.getByLabel('Name').fill(`Space ${Date.now().toString(36)}${++spaces}`);
  await page.getByRole('button', { name: 'Create space' }).click();
  await page.getByLabel('Page title').fill(title);
  await page.getByRole('button', { name: 'Create page' }).click();
  await expect(page).toHaveURL(/\/admin\/pages\/\d+\/edit$/);
}

const content = (page: Page) => page.locator('.ProseMirror');
const saveStatus = (page: Page) => page.locator('[data-save-status]');
const stateLabel = (page: Page) => page.locator('[data-state-label]');

/** Publishes, then opens the page as readers see it. */
async function publishAndView(page: Page): Promise<void> {
  await expect(saveStatus(page)).toHaveText('Saved');
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(stateLabel(page)).toHaveText(/Published/);
  // Clear feedback: a notice, and a button that says there's nothing left to publish.
  await expect(page.locator('[data-notice]')).toContainText(
    'Published. Readers now see this version.',
  );
  await expect(page.locator('[data-publish]')).toHaveText('Published');
  await expect(page.locator('[data-publish]')).toBeDisabled();
  const href = await page.locator('[data-view]').getAttribute('href');
  await page.goto(href ?? '/');
}

test('write, format, save and publish a page', async ({ page }) => {
  await newPage(page, 'Getting started');
  const editorUrl = page.url();
  // A new draft has nothing to view or unpublish yet.
  await expect(page.getByRole('link', { name: 'View on site' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Unpublish' })).toBeHidden();

  await content(page).click();
  await page.keyboard.type('Hello world');

  // "/" menu: filter, then Enter inserts the block.
  await page.keyboard.press('Enter');
  await page.keyboard.type('/code');
  await expect(page.getByRole('option', { name: /Code/ })).toBeVisible();
  await page.keyboard.press('Enter');
  // An empty code block shows no "Write something" placeholder over its header.
  const codeBlock = content(page).locator('.code-block');
  await expect(codeBlock).toHaveClass(/is-empty/);
  await expect(codeBlock).toHaveCSS('content', 'none', { pseudo: 'before' });
  await page.keyboard.type('echo hi');
  // The block's own header: file name and language, coloured as you type.
  await page.getByLabel('File name').fill('run.sh');
  await page.getByLabel('Language').selectOption('bash');
  await expect(content(page).locator('pre .tok-function')).toHaveText('echo');

  // "+ Add block" opens the same menu on a new line.
  await page.getByRole('button', { name: 'Add block' }).click();
  await page.keyboard.type('warn');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Careful');

  // Select a word, then use the formatting toolbar.
  await content(page)
    .getByText('Hello world')
    .dblclick({ position: { x: 60, y: 5 } });
  await page.getByRole('button', { name: 'Bold' }).click();

  await publishAndView(page);
  const article = page.locator('.content');
  await expect(article.locator('strong')).toHaveText('world');
  await expect(article.locator('.code__filename')).toHaveText('run.sh');
  await expect(article.locator('code')).toContainText('echo hi');
  await expect(article.locator('.code__language')).toHaveText('Bash');
  await expect(article.locator('code .tok-function')).toHaveText('echo');
  await expect(article.locator('.callout--warning')).toContainText('Careful');

  // The draft survives a reload, and later edits show as unpublished changes.
  await page.goto(editorUrl);
  await expect(content(page).locator('strong')).toHaveText('world');
  await content(page).getByText('Careful').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' now');
  await expect(saveStatus(page)).toHaveText('Saved');
  await expect(stateLabel(page)).toHaveText(/Unpublished changes/);

  // Publishing the changes confirms it too.
  const publishChanges = page.getByRole('button', { name: 'Publish changes' });
  await expect(publishChanges).toBeEnabled();
  await publishChanges.click();
  await expect(page.locator('[data-notice]')).toContainText('Readers now see this version.');
  await expect(stateLabel(page)).toHaveText(/Published/);

  // Typing again hides the notice and offers to publish once more.
  await content(page).getByText('Careful now').click();
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await expect(page.locator('[data-notice]')).toBeHidden();
  await expect(publishChanges).toBeEnabled();

  // Unpublishing says so as well.
  await page.getByRole('button', { name: 'Unpublish' }).click();
  await expect(page.locator('[data-notice]')).toContainText("Readers can't see this page now");
  await expect(stateLabel(page)).toHaveText(/Draft/);
});

test('inserts details, tables and task lists from the "/" menu', async ({ page }) => {
  await newPage(page, 'Lab one');
  await content(page).click();

  await page.keyboard.type('/spoiler');
  await page.keyboard.press('Enter');
  await expect(content(page).locator('summary')).toHaveText('Click to show');
  // A new section starts open: Enter after the summary moves into the hidden
  // part. (Tiptap checks it is on screen, so wait for that first.)
  await expect(content(page).locator('[data-type="detailsContent"]')).toBeVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.type('The flag');
  await expect(content(page).locator('[data-type="detailsContent"]')).toHaveText('The flag');

  await page.getByRole('button', { name: 'Add block' }).click();
  await page.keyboard.type('table');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Name');
  await page.getByRole('button', { name: 'Add column' }).click();
  await expect(content(page).locator('tr').first().locator('th')).toHaveCount(4);

  await page.getByRole('button', { name: 'Add block' }).click();
  await page.keyboard.type('todo');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Read the docs');

  await publishAndView(page);
  const article = page.locator('.content');
  await expect(article.locator('details')).toContainText('The flag');
  await expect(article.locator('table th').first()).toHaveText('Name');
  await expect(article.locator('table tr').first().locator('th')).toHaveCount(4);
  await expect(article.locator('ul.tasks')).toContainText('Read the docs');
});

test('code pasted from VS Code becomes a highlighted block', async ({ page }) => {
  await newPage(page, 'Pasted');
  await content(page).click();
  // VS Code puts its own language name ("shellscript") on the clipboard.
  // (A string, because these tests aren't type-checked against the DOM.)
  await page.evaluate(`(() => {
    const data = new DataTransfer();
    data.setData('text/plain', 'echo hi\\r\\nls -la\\r\\n');
    data.setData('vscode-editor-data', JSON.stringify({ mode: 'shellscript' }));
    document.activeElement.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  })()`);
  await expect(page.getByLabel('Language')).toHaveValue('bash');
  await expect(content(page).locator('pre .tok-function').first()).toHaveText('echo');

  await publishAndView(page);
  await expect(page.locator('.content .code__language')).toHaveText('Bash');
  await expect(page.locator('.content code .tok-function').first()).toHaveText('echo');
});

test('moves blocks with Alt+Shift+arrow keys', async ({ page }) => {
  await newPage(page, 'Order');
  await content(page).click();
  await page.keyboard.type('First');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Second');
  await page.keyboard.press('Alt+Shift+ArrowUp');
  await expect(content(page).locator('p')).toHaveText(['Second', 'First']);
  await expect(saveStatus(page)).toHaveText('Saved');
});

test("doesn't overwrite changes made in another tab", async ({ page, context }) => {
  await newPage(page, 'Busy page');

  // Merely opening the page elsewhere changes nothing.
  const other = await context.newPage();
  await other.goto(page.url());
  await content(other).click();
  await other.keyboard.type('From the other tab');
  await expect(saveStatus(other)).toHaveText('Saved');

  await content(page).click();
  await page.keyboard.type('From this tab');
  await expect(saveStatus(page)).toHaveText(/changed somewhere else/);
  await expect(page.getByRole('alert')).toContainText('changed somewhere else');
  // The other tab's text is still what's stored.
  await other.reload();
  await expect(content(other)).toContainText('From the other tab');
});
