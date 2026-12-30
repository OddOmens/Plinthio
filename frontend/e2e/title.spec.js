import { test, expect } from '@playwright/test';
import { signIn, volumes, setProgress, seriesUrl } from './helpers.js';

test('title page on a phone: one-line main button, labelled actions menu', async ({ page, request }) => {
  const token = await signIn(page, request);
  const [vol1] = await volumes(request, token);
  await setProgress(request, token, vol1.id, 12);
  await page.goto(seriesUrl);

  const cta = page.getByRole('button', { name: /Continue Reading/ });
  await expect(cta).toBeVisible();
  // One line (h-11), not wrapped onto two.
  expect((await cta.boundingBox()).height).toBeLessThan(56);

  // On phones the actions are in a labelled menu, not an icon-only row.
  await expect(page.getByRole('button', { name: 'Reset History' })).toBeHidden();
  await page.getByRole('button', { name: 'More actions' }).click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem', { name: 'Reset History' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: /Mark All/ })).toBeVisible();
});

test('volume cards on a phone: main button plus a sheet of labelled actions', async ({ page, request }) => {
  const token = await signIn(page, request);
  const [vol1] = await volumes(request, token);
  await setProgress(request, token, vol1.id, 0);
  await page.goto(seriesUrl);

  // Each card fits on screen: no action row spilling past the viewport's edge.
  const more = page.getByRole('button', { name: /^More for/ }).first();
  await more.scrollIntoViewIfNeeded();
  const box = await more.boundingBox();
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width);

  await more.click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('button', { name: /Skip this/ })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Bookmarks & notes' })).toBeVisible();
  await sheet.getByRole('button', { name: /Skip this/ }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByText('Skipped').first()).toBeVisible();
});

test('a volume\'s sheet opens the editor for that one volume', async ({ page, request }) => {
  const token = await signIn(page, request);
  const [vol1] = await volumes(request, token);
  await page.goto(seriesUrl);

  await page.getByRole('button', { name: /^More for/ }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Edit details' }).click();
  const editor = page.getByRole('dialog', { name: vol1.title, exact: true });
  await editor.getByRole('tab', { name: 'Details' }).click();
  await expect(editor.getByLabel('Title', { exact: true })).toHaveValue(vol1.title);
  // Nothing changed, so it closes without asking.
  await editor.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('the app install guide opens from a /docs#pwa link and shows HTTPS status', async ({ page, request }) => {
  await signIn(page, request);
  await page.goto('/docs#pwa');
  await expect(page.getByText('Step 1: Secure connection (HTTPS)')).toBeVisible();
  // The test server runs without HTTPS.
  await expect(page.getByText('The easy way: Tailscale')).toBeVisible();
  await expect(page.getByText("Plinthio's own HTTPS isn't turned on for this server.")).toBeVisible();
});

test('Rotten Tomatoes scores show beside the other ratings, whichever are known', async ({ page, request }) => {
  await signIn(page, request);
  let rottenTomatoes = { critics: 94, audience: 88 };
  await page.route('**/api/ratings/*', async (route) => {
    const body = await (await route.fetch()).json();
    await route.fulfill({ json: { ...body, external: { source: 'tmdb', rating: 8.2, scale: 10, votes: 900 }, rottenTomatoes } });
  });
  await page.goto(seriesUrl);
  const scores = page.getByTestId('rotten-tomatoes');
  await expect(scores).toContainText('Critics 94%');
  await expect(scores).toContainText('Audience 88%');
  await expect(scores).toHaveAttribute('href', 'https://mdblist.com');
  const box = await scores.boundingBox();
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width);
  // A picture for each, named for screen readers.
  await expect(scores.locator('svg')).toHaveCount(2);
  if (process.env.SHOTS) {
    await scores.locator('..').screenshot({ path: `${process.env.SHOTS}/dark.png` });
    await page.evaluate(() => document.documentElement.classList.remove('dark'));
    await scores.locator('..').screenshot({ path: `${process.env.SHOTS}/light.png` });
  }

  rottenTomatoes = { critics: null, audience: 71 };
  await page.reload();
  await expect(scores).toContainText('Audience 71%');
  await expect(scores).not.toContainText('Critics');

  rottenTomatoes = null;
  await page.reload();
  await expect(page.getByText('8.2')).toBeVisible();
  await expect(scores).toHaveCount(0);
});

test('Admin has a card for the MDBList key, and the source says it needs one', async ({ page, request }) => {
  await signIn(page, request);
  await page.goto('/admin?tab=metadata#metadata-mdblist-key');
  await expect(page.getByLabel('MDBList API key')).toBeVisible();
  await expect(page.locator('#metadata-mdblist-key')).toContainText('Not set');
  if (process.env.SHOTS) await page.locator('#metadata-mdblist-key').screenshot({ path: `${process.env.SHOTS}/admin.png` });
});
