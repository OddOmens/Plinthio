import { test, expect } from '@playwright/test';
import { signIn } from './helpers.js';

// A set filter has a see-through tint, which a <select>'s open list can't draw, so the options
// carry solid theme colours (otherwise white text on white in the dark theme).
test('a set shelf filter still opens a readable list in the dark theme', async ({ page, request }) => {
  await signIn(page, request);
  await page.goto('/');
  await page.evaluate(() => document.documentElement.classList.add('dark'));

  // The filters sit behind the toolbar's Filters button.
  await page.getByRole('button', { name: /^Filters/ }).click();
  const status = page.getByRole('dialog', { name: 'Filters' }).getByRole('combobox', { name: 'Progress' });
  await status.selectOption('in_progress');
  const colours = await status.evaluate((select) => [...select.options].map((o) => {
    const style = getComputedStyle(o);
    return { background: style.backgroundColor, text: style.color };
  }));
  for (const { background, text } of colours) {
    expect(background, 'a solid background, not transparent').not.toMatch(/rgba\(.*, 0\)|transparent/);
    expect(background).not.toBe(text);
    expect(background, 'dark, under the dark theme').not.toBe('rgb(255, 255, 255)');
  }
});

// The side bar's Libraries rows link to /?library=<id>: the shelf shows only that library,
// named in a chip that takes the shelf back to everything.
test('a library link narrows the shelf until its chip is removed', async ({ page, request }) => {
  const token = await signIn(page, request);
  const nav = await (await request.get('/api/nav', { headers: { Authorization: `Bearer ${token}` } })).json();
  const library = nav.libraries.find((lib) => lib.count > 0);
  expect(library, 'the setup test made a library with something in it').toBeTruthy();

  const loaded = page.waitForResponse((r) => r.url().includes('/api/items?') && r.url().includes(`libraryId=${library.id}`));
  await page.goto(`/?library=${library.id}`);
  expect((await loaded).ok()).toBeTruthy();

  const remove = page.getByRole('button', { name: `Stop showing only ${library.name}` });
  await expect(remove).toBeVisible();
  await remove.click();
  await expect(remove).toHaveCount(0);
  await expect(page).not.toHaveURL(/library=/);
});
