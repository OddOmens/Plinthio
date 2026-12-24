import { test, expect } from '@playwright/test';
import { signIn, bookId } from './helpers.js';

// Importing from another app: choose an export, check the preview, confirm, and find the
// highlight drawn in the book. The file follows BookOrbit's highlights export (JSON).
const KEEPER = 'The lantern keeper climbed the stairs at dusk, counting each step as the keeper always had.';
const PASSAGE = 'harbour settled into its evening hush';

// The third paragraph of chapter 2. The sentence is in every paragraph, so only the
// position tells this one apart.
function exportFile() {
  const start = KEEPER.length + 1 + 'Below her the '.length;
  return JSON.stringify([
    {
      id: 1, bookId: 7, bookTitle: 'The Lantern Keeper', author: 'E2E Author', chapterTitle: 'Chapter 2',
      text: PASSAGE, note: 'Imported note', color: '#4ADE80', style: 'highlight', origin: 'web', page: null,
      cfi: `epubcfi(/6/4!/4/8,/1:${start},/1:${start + PASSAGE.length})`, xpointer: null,
      highlightedAt: '2026-05-01T09:00:00.000Z', createdAt: '2026-05-01T09:00:00.000Z', isbn: null
    },
    {
      id: 2, bookId: 8, bookTitle: 'A Book This Server Lacks', author: 'Someone Else', chapterTitle: null,
      text: 'Not here.', note: null, color: '#FACC15', style: 'highlight', origin: 'web', page: null,
      cfi: null, xpointer: null, highlightedAt: null, createdAt: '2026-05-01T09:00:00.000Z', isbn: null
    }
  ], null, 2);
}

// Labels and counts are never cut short: nothing in the card is wider than its box.
async function expectNothingClipped(card) {
  const clipped = await card.evaluate((root) => [...root.querySelectorAll('button, label, span, dt')]
    .filter((el) => el.offsetParent && el.scrollWidth > el.clientWidth + 1)
    .map((el) => el.textContent.trim()));
  expect(clipped).toEqual([]);
}

test('import highlights from BookOrbit: preview, confirm, and see them in the book', async ({ page, request }) => {
  const token = await signIn(page, request);
  const id = await bookId(request, token);

  await page.goto('/settings?tab=sync');
  const card = page.locator('#sync-import');
  await expect(card.getByRole('radio', { name: /BookOrbit/ })).toHaveAttribute('aria-checked', 'true');
  await expect(card.getByText('Annotations → Export → JSON', { exact: false })).toBeVisible();

  await card.locator('input[type=file]').setInputFiles({ name: 'library-annotations-2026-12-24.json', mimeType: 'application/json', buffer: Buffer.from(exportFile()) });
  const preview = card.getByTestId('import-preview');
  await expect(preview).toBeVisible();
  await expect(preview.getByText('library-annotations-2026-12-24.json · Highlights')).toBeVisible();
  await expect(preview.getByText('To add: 1')).toBeVisible();
  await expect(preview.getByText('No match: 1')).toBeVisible();
  await preview.getByText("1 title wasn't matched").click();
  await expect(preview.getByText('A Book This Server Lacks')).toBeVisible();
  await expectNothingClipped(card);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectNothingClipped(card);
  await page.setViewportSize({ width: 390, height: 664 });

  await preview.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(preview.getByText('Imported.', { exact: false })).toBeVisible();
  await expect(preview.getByText('Added: 1')).toBeVisible();

  // Saved where the reader saves its own, at the exact paragraph, in the reader's colour.
  const res = await request.get(`/api/highlights/${id}`, { headers: { Authorization: `Bearer ${token}` } });
  const imported = (await res.json()).highlights.find((h) => h.text === PASSAGE);
  expect(imported).toMatchObject({ color: 'green', note: 'Imported note', chapter: 'Chapter 2' });
  expect(imported.cfi_range).toBe(`epubcfi(/6/4!/4/8,/1:${KEEPER.length + 15},/1:${KEEPER.length + 15 + PASSAGE.length})`);

  // Choosing it in the notebook goes there, and epub.js draws it.
  await page.goto(`/title/${id}`);
  await page.getByRole('button', { name: /Start Reading|Continue Reading|Read Again/ }).first().click();
  await expect(page.frameLocator('iframe').first().locator('p').first()).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Contents, bookmarks and highlights' }).click();
  const notebook = page.getByRole('dialog', { name: 'Notebook' });
  await notebook.getByRole('tab', { name: /Highlights/ }).click();
  await notebook.getByText(PASSAGE, { exact: false }).click();
  await expect(page.locator(`g.plinthio-hl[data-id="${imported.id}"]`)).toBeAttached({ timeout: 15_000 });
});
