import { escapeHtml, invitationEmail, otpEmail } from './email-templates';

describe('email templates', () => {
  it('renders the OTP code, logo and expiry in HTML and plain text', () => {
    const mail = otpEmail('login', '482913', 10);
    expect(mail.subject).toBe('Your OpsIntel sign-in code');
    expect(mail.text).toContain('482913');
    expect(mail.html).toContain('Ops<span');
    expect(mail.html).toContain('10 minutes');
    // Digits are separated by hair spaces for readability; all six are present.
    expect(mail.html.replace(/&#8202;/g, '')).toContain('482913');
  });

  it.each([
    ['verify-email', 'Verify your OpsIntel email'],
    ['password-reset', 'Reset your OpsIntel password'],
  ] as const)('uses a purpose-specific subject for %s', (purpose, subject) => {
    expect(otpEmail(purpose, '123456', 10).subject).toBe(subject);
  });

  it('escapes user-controlled names in the invitation', () => {
    const mail = invitationEmail({
      inviterName: '<script>x</script>',
      teamName: 'Acme & Co',
      acceptUrl: 'https://app.example/accept-invite?token=abc',
      expiresInDays: 7,
    });
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('&lt;script&gt;');
    expect(mail.html).toContain('Acme &amp; Co');
    expect(mail.html).toContain('href="https://app.example/accept-invite?token=abc"');
  });

  it('escapes quotes', () => {
    expect(escapeHtml(`"'`)).toBe('&quot;&#39;');
  });
});
