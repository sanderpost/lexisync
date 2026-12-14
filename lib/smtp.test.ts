import { afterEach, describe, expect, it, vi } from 'vitest';

const sendMail = vi.fn();
const createTransport = vi.fn(() => ({ sendMail }));
vi.mock('nodemailer', () => ({ default: { createTransport } }));

const smtp = await import('./smtp');

afterEach(() => {
  delete process.env.SMTP_URL;
  delete process.env.SMTP_FROM;
  vi.clearAllMocks();
});

describe('smtp (P1-06)', () => {
  it('is configured only with both SMTP_URL and SMTP_FROM', () => {
    expect(smtp.isSmtpConfigured()).toBe(false);
    process.env.SMTP_URL = 'smtp://localhost:1025';
    expect(smtp.isSmtpConfigured()).toBe(false);
    process.env.SMTP_FROM = 'LexiSync <noreply@example.com>';
    expect(smtp.isSmtpConfigured()).toBe(true);
  });

  it('sends through a cached transport and refuses when not configured', async () => {
    await expect(smtp.sendMail({ to: 'a@x', subject: 's', text: 't' })).rejects.toThrow(
      'smtp_not_configured',
    );
    process.env.SMTP_URL = 'smtp://localhost:1025';
    await expect(smtp.sendMail({ to: 'a@x', subject: 's', text: 't' })).rejects.toThrow(
      'smtp_not_configured',
    );
    process.env.SMTP_FROM = 'noreply@example.com';
    sendMail.mockResolvedValue({});
    await smtp.sendMail({ to: 'a@x', subject: 's', text: 't' });
    await smtp.sendMail({ to: 'b@x', subject: 's', text: 't' });
    expect(createTransport).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0]).toEqual({
      from: 'noreply@example.com',
      to: 'a@x',
      subject: 's',
      text: 't',
    });
    process.env.SMTP_URL = 'smtp://other:1025';
    await smtp.sendMail({ to: 'c@x', subject: 's', text: 't' });
    expect(createTransport).toHaveBeenCalledTimes(2);
  });
});
