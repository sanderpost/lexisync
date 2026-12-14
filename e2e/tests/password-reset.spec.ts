import { randomBytes } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { OWNER } from '../fixtures';

/**
 * P1-06: password reset by email, end to end, without real SMTP.
 * The app sends the reset mail to a test mailbox (Mailpit). The test reads the
 * reset link from the Mailpit API (MAILPIT_URL, default http://127.0.0.1:8025).
 * The app under test needs SMTP_URL pointing at that mailbox and SMTP_FROM.
 */
const MAILPIT = (process.env.MAILPIT_URL || 'http://127.0.0.1:8025').replace(/\/$/, '');

type MailpitSummary = { ID: string; To: { Address: string }[] };

async function waitForResetLink(request: APIRequestContext, email: string): Promise<string> {
  let link = '';
  await expect
    .poll(
      async () => {
        const list = await request.get(`${MAILPIT}/api/v1/messages?limit=200`);
        if (!list.ok()) return '';
        const { messages } = (await list.json()) as { messages: MailpitSummary[] };
        const mine = messages.find((m) =>
          m.To.some((t) => t.Address.toLowerCase() === email.toLowerCase()),
        );
        if (!mine) return '';
        const msg = await request.get(`${MAILPIT}/api/v1/message/${mine.ID}`);
        const body = (await msg.json()) as { Text?: string; HTML?: string };
        const m = `${body.Text || ''}\n${body.HTML || ''}`.match(
          /https?:\/\/[^\s"'<>]+\/reset-password\?token=[A-Za-z0-9_%.-]+/,
        );
        link = m ? m[0] : '';
        return link;
      },
      { message: `reset mail for ${email} in Mailpit`, timeout: 20_000 },
    )
    .not.toBe('');
  return link;
}

async function signIn(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  // Enter instead of a click: see smoke.spec.ts (WebKit on macOS).
  await page.locator('input[type="password"]').press('Enter');
}

async function isSignedIn(page: Page, email: string): Promise<boolean> {
  const me = await page.request.get('/api/auth/me');
  return JSON.stringify(await me.json()).includes(email);
}

test.describe('password reset (P1-06)', () => {
  test('reset by emailed link: new password works, old password and old sessions do not, link is single-use', async ({
    page,
    browser,
    request,
  }, testInfo) => {
    test.skip(!OWNER.password, 'SEED_ADMIN_PASSWORD must be set');
    const id = `${testInfo.project.name}-${Date.now()}-${randomBytes(3).toString('hex')}`;
    const email = `e2e-reset-${id}@lexisync.test`;
    const oldPassword = `old-${randomBytes(8).toString('hex')}`;
    const newPassword = `new-${randomBytes(8).toString('hex')}`;
    // Reset requests are limited to 5 per hour per IP; give each run its own client IP.
    const clientIp = `198.51.${Math.floor(Math.random() * 250)}.${1 + Math.floor(Math.random() * 250)}`;

    // A dedicated user, so the seeded accounts keep their password for other specs.
    await signIn(page, OWNER.email, OWNER.password);
    await page.waitForURL((url) => !url.pathname.startsWith('/login'));
    const created = await page.request.post('/api/admin/users', {
      data: { email, password: oldPassword, name: 'E2E Reset' },
    });
    expect(created.status(), await created.text()).toBeLessThan(300);

    // The user is signed in on another device before the reset.
    const otherDevice = await browser.newContext({ ignoreHTTPSErrors: true });
    const other = await otherDevice.newPage();
    await signIn(other, email, oldPassword);
    await other.waitForURL((url) => !url.pathname.startsWith('/login'));
    expect(await isSignedIn(other, email)).toBe(true);

    // Forgot password through the UI.
    const visitor = await browser.newContext({
      ignoreHTTPSErrors: true,
      extraHTTPHeaders: { 'x-forwarded-for': clientIp },
    });
    const forgot = await visitor.newPage();
    await forgot.goto('/login');
    // The link is shown because SMTP is configured. Open it by URL: in Playwright's
    // WebKit on macOS a click on this link does not navigate (same as the smoke spec).
    await expect(forgot.getByTestId('forgot-password-link')).toHaveAttribute(
      'href',
      '/forgot-password',
    );
    await forgot.goto('/forgot-password');
    await expect(forgot).toHaveURL(/\/forgot-password/);
    await forgot.getByTestId('forgot-email').fill(email);
    await forgot.getByTestId('forgot-email').press('Enter');
    await expect(forgot.getByTestId('forgot-done')).toBeVisible();

    // Read the link from the test mailbox and choose a new password.
    const link = await waitForResetLink(request, email);
    const resetPath = new URL(link).pathname + new URL(link).search;
    await forgot.goto(resetPath);
    await forgot.getByTestId('reset-password').fill(newPassword);
    await forgot.getByTestId('reset-confirm').fill(newPassword);
    await forgot.getByTestId('reset-confirm').press('Enter');
    await expect(forgot.getByTestId('reset-done')).toBeVisible();

    // The link works only once.
    await forgot.goto(resetPath);
    await forgot.getByTestId('reset-password').fill(`${newPassword}-again`);
    await forgot.getByTestId('reset-confirm').fill(`${newPassword}-again`);
    await forgot.getByTestId('reset-confirm').press('Enter');
    await expect(forgot.getByTestId('reset-error')).toBeVisible();
    await expect(forgot.getByTestId('reset-done')).toHaveCount(0);

    // Old password no longer works; new password does.
    const after = await browser.newContext({ ignoreHTTPSErrors: true });
    const login = await after.newPage();
    await signIn(login, email, oldPassword);
    await expect(login).toHaveURL(/\/login/);
    expect(await isSignedIn(login, email)).toBe(false);
    await signIn(login, email, newPassword);
    await login.waitForURL((url) => !url.pathname.startsWith('/login'));
    expect(await isSignedIn(login, email)).toBe(true);

    // The session from before the reset is signed out.
    expect(await isSignedIn(other, email)).toBe(false);
    await other.goto('/dashboard');
    await expect(other).toHaveURL(/\/login/);

    await otherDevice.close();
    await visitor.close();
    await after.close();
  });
});
