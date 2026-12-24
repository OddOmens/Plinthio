import { test, expect } from '@playwright/test';
import { signIn } from './helpers.js';

test('Settings → Devices: this device is listed and can be renamed', async ({ page, request }) => {
  await signIn(page, request);
  await page.goto('/settings?tab=devices');

  const list = page.getByRole('list', { name: 'Signed in' });
  const current = list.getByRole('listitem').filter({ hasText: 'This device' });
  await expect(current).toHaveCount(1);

  const name = `Phone ${Date.now() % 100000}`;
  await current.getByRole('button', { name: /^Rename/ }).click();
  // While its name is being edited the row drops the badge, and it's the only row editing.
  const field = list.getByLabel('Device name');
  await field.fill(name);
  const saved = page.waitForResponse((r) => r.url().includes('/api/auth/sessions/') && r.request().method() === 'PATCH');
  await list.getByRole('button', { name: 'Save', exact: true }).click();
  expect((await saved).ok()).toBeTruthy();
  await expect(current.getByText(name, { exact: true })).toBeVisible();
  // Focus goes back to the button that opened the field.
  await expect(current.getByRole('button', { name: /^Rename/ })).toBeFocused();

  // The name is the server's, not just this page's.
  await page.reload();
  await expect(page.getByRole('list', { name: 'Signed in' }).getByRole('listitem').filter({ hasText: 'This device' })).toContainText(name);
});

test('the account menu has "Link a device", in full, leading to /link', async ({ page, request }) => {
  await signIn(page, request);
  await page.goto('/settings');

  await page.getByRole('button', { name: /^Account menu for/ }).filter({ visible: true }).first().click();
  const item = page.getByRole('menuitem', { name: 'Link a device' });
  await expect(item).toBeVisible();
  // Never cut off: the label fits on its line.
  expect(await item.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
  await item.click();
  await expect(page).toHaveURL(/\/link(\?|$)/);
});
