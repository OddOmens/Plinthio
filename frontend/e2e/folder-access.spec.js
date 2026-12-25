import { test, expect } from '@playwright/test';
import { ADMIN, bookId, signIn } from './helpers.js';

// Admin → Users → Edit → What they can see: the admin limits a viewer to one series of the
// comic folder and nothing of Books, and gives everything back again.
const VIEWER = { username: 'limited', password: 'limited-password-1' };

test('an admin chooses what an account can see', async ({ page, request }) => {
  const admin = (await (await request.post('/api/auth/login', { data: ADMIN })).json()).token;
  const adminHeaders = { Authorization: `Bearer ${admin}` };
  await bookId(request, admin); // makes sure the Books folder exists and has a book in it
  await request.post('/api/users', { headers: adminHeaders, data: VIEWER }); // already there on a rerun
  const { users } = await (await request.get('/api/users', { headers: adminHeaders })).json();
  const viewer = users.find((u) => u.username === VIEWER.username);
  await request.put(`/api/users/${viewer.id}/access`, { headers: adminHeaders, data: { access: null } });

  const viewerToken = (await (await request.post('/api/auth/login', { data: VIEWER })).json()).token;
  const seen = async () => {
    const { items } = await (await request.get('/api/items?limit=500', { headers: { Authorization: `Bearer ${viewerToken}` } })).json();
    return items;
  };
  const before = await seen();
  expect(before.some((i) => i.media_type === 'book')).toBeTruthy();

  const { libraries } = await (await request.get('/api/libraries', { headers: adminHeaders })).json();
  const books = libraries.find((l) => l.type === 'books');
  const comics = libraries.find((l) => l.id !== books.id);

  await signIn(page, request);
  await page.goto('/admin?tab=users');
  await page.getByRole('button', { name: new RegExp(VIEWER.username) }).first().click();
  await expect(page.getByText('Everything on the server.')).toBeVisible();
  await page.getByRole('button', { name: 'Change', exact: true }).click();

  const dialog = page.getByRole('dialog', { name: `What ${VIEWER.username} can see` });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('combobox', { name: `What they can see in ${comics.name}` }).selectOption('only');
  await expect(dialog.getByText('Nothing chosen yet, so nothing in this folder shows.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Choose titles' }).click();
  await dialog.getByRole('checkbox', { name: /Test Series/ }).check();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog.getByText('Shows only these:')).toBeVisible();
  await dialog.getByRole('combobox', { name: `What they can see in ${books.name}` }).selectOption('none');
  await dialog.getByLabel('Media folders added later').selectOption('none');

  const saved = page.waitForResponse((r) => r.url().includes(`/api/users/${viewer.id}/access`) && r.request().method() === 'PUT');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  expect((await saved).ok()).toBeTruthy();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Only what you chose.')).toBeVisible();

  const limited = await seen();
  expect(limited.length).toBeGreaterThan(0);
  expect(limited.every((i) => i.series === 'Test Series')).toBeTruthy();

  // Reopened, it shows what was saved; Give everything back undoes it.
  await page.getByRole('button', { name: 'Change', exact: true }).click();
  await expect(dialog.getByRole('combobox', { name: `What they can see in ${books.name}` })).toHaveValue('none');
  await expect(dialog.getByText('Test Series')).toBeVisible();
  const cleared = page.waitForResponse((r) => r.url().includes(`/api/users/${viewer.id}/access`) && r.request().method() === 'PUT');
  await dialog.getByRole('button', { name: 'Give everything back' }).click();
  expect((await cleared).ok()).toBeTruthy();
  await expect(page.getByText('Everything on the server.')).toBeVisible();
  expect((await seen()).length).toBe(before.length);
});
