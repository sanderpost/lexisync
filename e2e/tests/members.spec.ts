import { randomBytes, randomInt } from 'node:crypto';
import { expect, test, type Page } from '../test';
import { OWNER } from '../fixtures';
import { signIn } from '../auth';

/**
 * P2-01: team invitations end to end. The owner invites by email (SMTP is the test mailbox, so
 * the link is also shown), a new person creates an account from the link, an existing account
 * signs in through the return-to and accepts, roles change, a member is removed.
 */
const PASSWORD = () => 'pw-' + randomBytes(8).toString('hex');
const ip = () => '198.18.' + randomInt(256) + '.' + randomInt(1, 251);

async function me(page: Page) {
  const res = await page.request.get('/api/auth/me');
  return {
    status: res.status(),
    body: (await res.json()) as {
      user?: { email: string } | null;
      organizations?: { id: string }[];
    },
  };
}

test.describe('team invitations (P2-01)', () => {
  test.beforeEach(() => {
    test.skip(!OWNER.password, 'SEED_ADMIN_PASSWORD must be set');
  });

  test('invite by link, new account, role change, removal; links work once', async ({
    page,
    browser,
  }, testInfo) => {
    const id = testInfo.project.name + '-' + Date.now() + '-' + randomBytes(3).toString('hex');
    const email = 'e2e-invite-' + id + '@lexisync.test';
    await signIn(page, OWNER.email, OWNER.password);
    await page.waitForURL((url) => !url.pathname.startsWith('/login'));

    // Invite through Settings > Members.
    await page.goto('/settings?section=members');
    await expect(page.getByTestId('members-panel')).toBeVisible();
    await expect(page.getByTestId('member-row').first()).toBeVisible();
    await page.getByTestId('invite-email').fill(email);
    await page.getByTestId('invite-submit').click();
    await expect(page.getByTestId('invite-result')).toBeVisible();
    const link = await page.getByTestId('invite-link').inputValue();
    expect(link).toContain('/invite?token=');
    await expect(page.getByTestId('pending-list')).toContainText(email);
    const path = new URL(link).pathname + new URL(link).search;

    // Someone who is not signed in creates an account from the link.
    const visitor = await browser.newContext({
      ignoreHTTPSErrors: true,
      extraHTTPHeaders: { 'x-forwarded-for': ip() },
    });
    const guest = await visitor.newPage();
    await guest.goto(path);
    await expect(guest.getByTestId('invite-register')).toBeVisible();
    await guest.getByTestId('invite-name').fill('E2E Invitee');
    await guest.getByTestId('invite-password').fill(PASSWORD());
    await guest.getByTestId('invite-password').press('Enter');
    await guest.waitForURL((url) => !url.pathname.startsWith('/invite'));
    expect((await me(guest)).body.user?.email).toBe(email);

    // The link is used up.
    const again = await browser.newContext({ ignoreHTTPSErrors: true });
    const other = await again.newPage();
    await other.goto(path);
    await expect(other.getByTestId('invite-invalid')).toBeVisible();
    await again.close();

    // The owner sees the new member, changes the role, and the change sticks.
    await page.goto('/settings?section=members');
    const row = page.getByTestId('member-row').filter({ hasText: email });
    await expect(row).toBeVisible();
    await expect(page.getByTestId('pending-list').getByText(email)).toHaveCount(0);
    await row.getByTestId('member-role').selectOption('admin');
    await page.reload();
    await expect(
      page.getByTestId('member-row').filter({ hasText: email }).getByTestId('member-role'),
    ).toHaveValue('admin');

    // Removing the member signs their session out (they had no other organization).
    await page
      .getByTestId('member-row')
      .filter({ hasText: email })
      .getByTestId('member-remove')
      .click();
    await page.getByTestId('member-remove-confirm').click();
    await expect(page.getByTestId('member-row').filter({ hasText: email })).toHaveCount(0);
    expect((await me(guest)).status).toBe(401);
    await visitor.close();
  });

  test('existing account: sign in through the return-to, accept; wrong account is told', async ({
    page,
    browser,
  }, testInfo) => {
    const id = testInfo.project.name + '-' + Date.now() + '-' + randomBytes(3).toString('hex');
    const email = 'e2e-invite-ex-' + id + '@lexisync.test';
    const password = PASSWORD();
    await signIn(page, OWNER.email, OWNER.password);
    await page.waitForURL((url) => !url.pathname.startsWith('/login'));
    const created = await page.request.post('/api/admin/users', {
      data: { email, password, name: 'E2E Existing' },
    });
    expect(created.status(), await created.text()).toBeLessThan(300);
    const invited = await page.request.post('/api/org/members/invitations', {
      data: { email, role: 'developer' },
    });
    expect(invited.status()).toBe(201);
    const { url } = (await invited.json()) as { url: string };
    const path = new URL(url).pathname + new URL(url).search;

    // Signed in as the owner, the page says the invitation is for someone else.
    await page.goto(path);
    await expect(page.getByTestId('invite-mismatch')).toBeVisible();

    // The invitee follows the sign-in link and lands back on the invitation.
    const ctx = await browser.newContext({
      ignoreHTTPSErrors: true,
      extraHTTPHeaders: { 'x-forwarded-for': ip() },
    });
    const guest = await ctx.newPage();
    await guest.goto(path);
    const href = await guest.getByTestId('invite-signin').getAttribute('href');
    expect(href).toContain('returnTo=');
    await guest.goto(href!);
    await guest.locator('input[type="email"]').fill(email);
    await guest.locator('input[type="password"]').fill(password);
    await guest.locator('input[type="password"]').press('Enter');
    await guest.waitForURL(/\/invite\?token=/);
    await guest.getByTestId('invite-accept').click();
    await guest.waitForURL((u) => !u.pathname.startsWith('/invite'));
    const after = await me(guest);
    expect(after.body.organizations).toHaveLength(2);
    await ctx.close();
  });
});
