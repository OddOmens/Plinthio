import { test, expect } from '@playwright/test';
import { ADMIN, signIn } from './helpers.js';

// Two-factor required away from home, for an account without it. The server doesn't trust any
// proxy here, so a browser that sends X-Forwarded-For counts as outside the home network.
const USER = { username: 'farfrom', password: 'farfrom-password-1' };

test('an account refused away from home: what it hears, its welcome step, and what the admin sees', async ({ page, request, browser }) => {
  const admin = await (await request.post('/api/auth/login', { data: ADMIN })).json();
  const auth = { Authorization: `Bearer ${admin.token}` };
  const before = (await (await request.get('/api/admin/network', { headers: auth })).json()).settings;
  expect((await request.patch('/api/admin/network', { headers: auth, data: { remoteAccess: true, require2faOutside: true } })).ok()).toBeTruthy();
  try {
    expect((await request.post('/api/users', { headers: auth, data: USER })).ok()).toBeTruthy();

    // From outside, in French: the right password, refused, and the hint in the reader's language.
    const away = await browser.newContext({ locale: 'fr-FR', extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.40' } });
    const outside = await away.newPage();
    await outside.goto('/login');
    await outside.getByLabel("Nom d'utilisateur").fill(USER.username);
    await outside.getByLabel('Mot de passe', { exact: true }).fill(USER.password);
    await outside.getByRole('button', { name: 'Se connecter' }).click();
    const fr = await import('../src/locales/fr/serverErrors.json', { with: { type: 'json' } });
    await expect(outside.getByText(`${fr.default.messages.wrongUsernameOrPasswordAway} (P107)`)).toBeVisible();
    await away.close();

    // At home the password is enough, and the welcome asks for two-factor before it's needed.
    await page.goto('/login');
    await page.getByLabel('Username').fill(USER.username);
    await page.getByLabel('Password', { exact: true }).fill(USER.password);
    await page.getByRole('button', { name: 'Sign In' }).click();
    const next = page.getByRole('button', { name: 'Continue' });
    await expect(page.getByText(/Welcome to/)).toBeVisible();
    await next.click(); // welcome
    await next.click(); // theme
    await next.click(); // accent
    await next.click(); // interests
    await page.getByRole('button', { name: 'Not now' }).click(); // import from another app
    await expect(page.getByRole('heading', { name: 'Two-factor for away from home' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Turn on two-factor' })).toBeVisible();
    // Required here, so the shared setup card mustn't call it optional.
    await expect(page.getByText(/^When it's on, signing in also asks/)).toBeVisible();
    await expect(page.getByText(/^Optional\./)).toHaveCount(0);
    await page.getByRole('button', { name: 'Not now' }).click();
    await expect(page.getByRole('button', { name: 'Start browsing' })).toBeVisible();

    // Their own history says why the outside sign-in failed.
    await page.getByRole('button', { name: 'Start browsing' }).click();
    await page.goto('/settings?tab=activity');
    await expect(page.getByText(/Needs two-factor away from home/).first()).toBeVisible();

    // The admin sees who is turned away, and why.
    await page.evaluate(() => localStorage.clear());
    await signIn(page, request);
    await page.goto('/admin?tab=network');
    const refused = page.locator('#network-refused-away');
    await expect(refused.getByText(/refused away from home/)).toBeVisible();
    await expect(refused.getByText(USER.username, { exact: true })).toBeVisible();
    await page.goto('/admin?tab=users');
    const row = page.getByRole('button', { name: new RegExp(`\\b${USER.username}\\b`) });
    await expect(row.getByText('Refused away from home', { exact: true })).toBeVisible();
    await page.goto('/admin?tab=activity');
    await expect(page.getByText(/Needs two-factor away from home/).first()).toBeVisible();
  } finally {
    await request.patch('/api/admin/network', { headers: auth, data: { require2faOutside: before.require2faOutside, remoteAccess: before.remoteAccess } });
  }
});
