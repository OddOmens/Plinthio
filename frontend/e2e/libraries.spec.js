import fs from 'fs';
import { test, expect } from '@playwright/test';
import { signIn, bookId, volumes, ADMIN } from './helpers.js';

// German words from the app's own files, so a wording change doesn't break the test.
function german(key, params = {}) {
  const [ns, ...path] = key.split('.');
  const file = JSON.parse(fs.readFileSync(new URL(`../src/locales/de/${ns}.json`, import.meta.url), 'utf8'));
  const text = path.reduce((node, part) => node[part], file);
  return text.replace(/\{(\w+)\}/g, (match, name) => params[name] ?? match);
}

async function makeLibrary(request, token, body) {
  const res = await request.post('/api/collections', { headers: { Authorization: `Bearer ${token}` }, data: body });
  expect(res.ok()).toBeTruthy();
  return (await res.json()).collection;
}

// Lists, smart lists and folders made by any app all sit on the one Libraries page, and the
// filters go by what each one holds.
test('every kind of library is on one page, filtered by what it holds', async ({ page, request }) => {
  const token = await signIn(page, request);
  const stamp = Date.now();
  const anything = await makeLibrary(request, token, { name: `Anything ${stamp}` });
  const reads = await makeLibrary(request, token, { name: `Reads ${stamp}`, type: 'readlist', category: 'read' });
  const smart = await makeLibrary(request, token, {
    name: `Manga rules ${stamp}`, type: 'smart', category: 'all', rules: { conditions: [{ field: 'mediaType', op: 'is', value: 'manga' }] }
  });

  await page.goto('/lists');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Libraries' })).toBeVisible();
  for (const lib of [anything, reads, smart]) await expect(main.getByRole('button', { name: new RegExp(lib.name) })).toBeVisible();

  const filters = main.getByRole('group', { name: 'Filter by kind of media' });
  await filters.getByRole('button', { name: 'Movies' }).click();
  await expect(filters.getByRole('button', { name: 'Movies' })).toHaveAttribute('aria-pressed', 'true');
  await expect(main.getByRole('button', { name: new RegExp(reads.name) })).toHaveCount(0);

  await filters.getByRole('button', { name: 'Read' }).click();
  await expect(main.getByRole('button', { name: new RegExp(reads.name) })).toBeVisible();
  // A smart library for any media shows under the kinds its rules pick right now.
  await expect(main.getByRole('button', { name: new RegExp(smart.name) })).toBeVisible();
  await expect(main.getByRole('button', { name: new RegExp(anything.name) })).toHaveCount(0);

  await filters.getByRole('button', { name: 'All' }).click();
  await main.getByRole('searchbox', { name: 'Search libraries' }).fill(`Anything ${stamp}`);
  await expect(main.getByRole('button', { name: new RegExp(anything.name) })).toBeVisible();
  await expect(main.getByRole('button', { name: new RegExp(reads.name) })).toHaveCount(0);

  // Every library opens in the same view, a smart one with its rules to edit.
  await main.getByRole('searchbox', { name: 'Search libraries' }).fill(smart.name);
  await main.getByRole('button', { name: new RegExp(smart.name) }).click();
  await expect(page).toHaveURL(new RegExp(`list=${smart.id}`));
  await expect(main.getByRole('button', { name: 'Edit rules' })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Rename' })).toBeVisible();
});

test('New library makes a plain library, or carries the name into the rules editor', async ({ page, request }) => {
  await signIn(page, request);
  const stamp = Date.now();
  await page.goto('/lists');
  const main = page.getByRole('main');

  await main.getByRole('button', { name: 'New library' }).first().click();
  let dialog = page.getByRole('dialog', { name: 'New library' });
  await dialog.getByRole('textbox', { name: 'Name' }).fill(`Plain ${stamp}`);
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(main.getByRole('heading', { name: `Plain ${stamp}` })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Add titles' })).toBeVisible();

  await page.goto('/lists');
  await main.getByRole('button', { name: 'New library' }).first().click();
  dialog = page.getByRole('dialog', { name: 'New library' });
  await dialog.getByRole('textbox', { name: 'Name' }).fill(`Smart ${stamp}`);
  await dialog.getByRole('checkbox', { name: /Smart library/ }).check();
  await dialog.getByRole('button', { name: 'Next' }).click();
  const editor = page.getByRole('dialog', { name: 'New smart library' });
  await expect(editor.getByRole('textbox', { name: 'Name' })).toHaveValue(`Smart ${stamp}`);
});

test('Add to library ticks and unticks a library from a title page', async ({ page, request }) => {
  const token = await signIn(page, request);
  const book = await bookId(request, token);
  const lib = await makeLibrary(request, token, { name: `Pick me ${Date.now()}` });

  await page.goto(`/title/${book}`);
  // On a phone the title's actions are in its labelled menu.
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menu').getByRole('menuitem', { name: 'Add to library' }).click();

  const picker = page.getByRole('dialog', { name: 'Add to a library' });
  const box = picker.getByRole('checkbox', { name: lib.name });
  await expect(box).toHaveAttribute('aria-checked', 'false');
  await box.click();
  await expect(box).toHaveAttribute('aria-checked', 'true');

  const held = async () => {
    const res = await request.get(`/api/collections/for-item/${book}`, { headers: { Authorization: `Bearer ${token}` } });
    return (await res.json()).folders.find((f) => f.id === lib.id)?.in_collection;
  };
  await expect.poll(held).toBe(1);
  await box.click();
  await expect(box).toHaveAttribute('aria-checked', 'false');
  await expect.poll(held).toBe(0);
});

// Everything a library row offers works from the keyboard alone, in another language too.
test('reorder, Show on Home, rename and delete work from the keyboard, in German', async ({ page, request }) => {
  const stamp = Date.now();
  const admin = (await (await request.post('/api/auth/login', { data: ADMIN })).json()).token;
  const username = `keys${stamp}`;
  expect((await request.post('/api/users', { headers: { Authorization: `Bearer ${admin}` }, data: { username, password: 'keyboard-password-1' } })).ok()).toBeTruthy();
  const login = await (await request.post('/api/auth/login', { data: { username, password: 'keyboard-password-1' } })).json();
  const headers = { Authorization: `Bearer ${login.token}` };
  expect((await request.patch('/api/users/preferences', { headers, data: { language: 'de', layoutMode: 'sidebar', onboardingComplete: true } })).ok()).toBeTruthy();
  const me = await (await request.get('/api/auth/me', { headers })).json();
  await page.goto('/login');
  await page.evaluate(({ token, user, mediaToken }) => {
    localStorage.setItem('plinthio_token', token);
    localStorage.setItem('plinthio_user', JSON.stringify(user));
    if (mediaToken) localStorage.setItem('plinthio_media_token', mediaToken);
  }, { token: login.token, user: me.user || login.user, mediaToken: login.mediaToken });

  const lib = await makeLibrary(request, login.token, { name: `Abendfilme ${stamp}` });
  const [first, second] = await volumes(request, login.token);
  for (const v of [first, second]) {
    expect((await request.post(`/api/collections/${lib.id}/items`, { headers, data: { itemId: v.id } })).ok()).toBeTruthy();
  }
  const order = async () => (await (await request.get(`/api/collections/${lib.id}`, { headers })).json()).entries.map((e) => e.id);
  const library = async () => (await (await request.get('/api/nav?fresh=1', { headers })).json()).lists.find((l) => l.id === lib.id);

  // Reorder: the first title moves back one place.
  await page.goto(`/lists?list=${lib.id}`);
  const later = page.getByRole('main').getByRole('button', { name: german('lists.moveLater') }).first();
  await later.focus();
  await page.keyboard.press('Enter');
  await expect.poll(order).toEqual([second.id, first.id]);

  // The side bar row's menu, from the drawer.
  await page.goto('/');
  await page.getByRole('button', { name: german('nav.openMenu') }).focus();
  await page.keyboard.press('Enter');
  let trigger = page.getByRole('button', { name: german('navigation.libraries.actionsFor', { name: lib.name }) });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem', { name: german('navigation.libraries.rename') })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem', { name: german('navigation.libraries.showOnHome') })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await library())?.pinnedHome).toBe(true);
  await expect(trigger).toBeFocused();

  // Rename: the name field takes focus with the old name selected; Enter saves.
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  const rename = page.getByRole('dialog', { name: german('navigation.libraries.renameTitle') });
  await expect(rename.getByRole('textbox')).toBeFocused();
  const renamed = `Filmabende ${stamp}`;
  await page.keyboard.type(renamed);
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await library())?.name).toBe(renamed);
  trigger = page.getByRole('button', { name: german('navigation.libraries.actionsFor', { name: renamed }) });
  await expect(trigger).toBeFocused();

  // Delete: ArrowUp opens on the last item. The question starts on Cancel, which leads back.
  await page.keyboard.press('ArrowUp');
  await expect(menu.getByRole('menuitem', { name: german('navigation.libraries.delete') })).toBeFocused();
  await page.keyboard.press('Enter');
  const confirm = page.getByRole('dialog', { name: german('navigation.libraries.deleteTitle', { name: renamed }) });
  await expect(confirm.getByRole('button', { name: german('common.cancel') })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(confirm).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(confirm.getByRole('button', { name: german('navigation.libraries.delete') })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(library).toBeUndefined();
});
