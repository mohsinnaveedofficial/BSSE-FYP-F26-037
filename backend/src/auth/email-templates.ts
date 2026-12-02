/**
 * Transactional email templates.
 *
 * Email clients strip <style>, SVG and most modern CSS, so everything here is
 * table-based with inline styles. The logo is drawn with table cells (three
 * bars + wordmark) so it renders without hosting an image.
 */

export type RenderedEmail = { subject: string; text: string; html: string };

const COLORS = {
  ink: '#0c1210',
  green: '#0f5f4f',
  paper: '#f4f2ec',
  card: '#fcfbf7',
  line: '#e3dfd5',
  muted: '#5d6660',
  faint: '#8a918b',
};

const FONT =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const MONO = "'SFMono-Regular', Menlo, Consolas, 'Liberation Mono', monospace";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function bar(height: number, color: string): string {
  return `<td valign="bottom" style="padding:0 1.5px;"><div style="width:4px;height:${height}px;background:${color};border-radius:1px;font-size:0;line-height:0;">&nbsp;</div></td>`;
}

function logo(): string {
  return `
  <table role="presentation" cellpadding="0" cellspacing="0" border="0">
    <tr>
      <td valign="bottom" style="padding-right:10px;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="height:24px;">
          <tr>${bar(10, COLORS.green)}${bar(17, COLORS.ink)}${bar(23, COLORS.ink)}</tr>
        </table>
      </td>
      <td valign="bottom" style="font-family:${FONT};font-size:19px;line-height:22px;font-weight:700;letter-spacing:-0.3px;color:${COLORS.ink};">
        Ops<span style="font-weight:400;color:#4c544f;">Intel</span>
      </td>
    </tr>
  </table>`;
}

function layout(options: {
  preheader: string;
  eyebrow: string;
  title: string;
  body: string;
  footnote: string;
}): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(options.title)}</title>
</head>
<body style="margin:0;padding:0;background:${COLORS.paper};-webkit-text-size-adjust:100%;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(options.preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${COLORS.paper};">
    <tr>
      <td align="center" style="padding:40px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;">
          <tr><td style="padding:0 4px 20px 4px;">${logo()}</td></tr>
          <tr>
            <td style="background:${COLORS.card};border:1px solid ${COLORS.line};border-radius:14px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr><td style="height:4px;background:${COLORS.green};border-radius:14px 14px 0 0;font-size:0;line-height:0;">&nbsp;</td></tr>
                <tr>
                  <td style="padding:32px 32px 28px 32px;font-family:${FONT};color:${COLORS.ink};">
                    <p style="margin:0 0 10px 0;font-family:${MONO};font-size:11px;letter-spacing:1.6px;text-transform:uppercase;color:${COLORS.faint};">${escapeHtml(options.eyebrow)}</p>
                    <h1 style="margin:0 0 14px 0;font-size:24px;line-height:30px;font-weight:600;letter-spacing:-0.4px;color:${COLORS.ink};">${escapeHtml(options.title)}</h1>
                    ${options.body}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 8px 0 8px;font-family:${FONT};font-size:12px;line-height:19px;color:${COLORS.faint};">
              ${options.footnote}
              <br><br>
              <span style="font-family:${MONO};font-size:10px;letter-spacing:1.2px;text-transform:uppercase;">OpsIntel &middot; ship with confidence, recover with control</span>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function paragraph(html: string): string {
  return `<p style="margin:0 0 18px 0;font-size:14.5px;line-height:23px;color:${COLORS.muted};">${html}</p>`;
}

function codeBlock(code: string): string {
  const digits = escapeHtml(code).split('').join('&#8202;');
  return `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 20px 0;">
    <tr>
      <td align="center" style="background:#ffffff;border:1px dashed #cdc8bb;border-radius:10px;padding:18px 12px;">
        <span style="font-family:${MONO};font-size:32px;line-height:38px;font-weight:700;letter-spacing:10px;color:${COLORS.ink};">${digits}</span>
      </td>
    </tr>
  </table>`;
}

function button(href: string, label: string): string {
  const safeHref = escapeHtml(href);
  return `
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 22px 0;">
    <tr>
      <td style="background:${COLORS.ink};border-radius:8px;">
        <a href="${safeHref}" target="_blank" style="display:inline-block;padding:13px 26px;font-family:${FONT};font-size:14px;font-weight:600;color:#f4f2ec;text-decoration:none;border-radius:8px;">${escapeHtml(label)} &rarr;</a>
      </td>
    </tr>
  </table>`;
}

function meta(rows: Array<[string, string]>): string {
  const cells = rows
    .map(
      ([label, value]) => `
    <tr>
      <td style="padding:9px 0;border-top:1px solid ${COLORS.line};font-family:${MONO};font-size:11px;letter-spacing:1px;text-transform:uppercase;color:${COLORS.faint};">${escapeHtml(label)}</td>
      <td align="right" style="padding:9px 0;border-top:1px solid ${COLORS.line};font-family:${MONO};font-size:12px;color:${COLORS.ink};">${escapeHtml(value)}</td>
    </tr>`,
    )
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 0 0;border-bottom:1px solid ${COLORS.line};">${cells}</table>`;
}

export type OtpPurpose = 'verify-email' | 'login' | 'password-reset';

const OTP_COPY: Record<
  OtpPurpose,
  { subject: string; eyebrow: string; title: string; intro: string }
> = {
  'verify-email': {
    subject: 'Verify your OpsIntel email',
    eyebrow: 'email verification',
    title: 'Confirm your email address',
    intro: 'Use this code to verify your email and finish creating your OpsIntel account.',
  },
  login: {
    subject: 'Your OpsIntel sign-in code',
    eyebrow: 'passwordless sign in',
    title: 'Your sign-in code',
    intro: 'Use this one-time code to sign in to OpsIntel. No password needed.',
  },
  'password-reset': {
    subject: 'Reset your OpsIntel password',
    eyebrow: 'password reset',
    title: 'Reset your password',
    intro: 'Use this code to choose a new password for your OpsIntel account.',
  },
};

export function otpEmail(
  purpose: OtpPurpose,
  code: string,
  expiresInMinutes: number,
): RenderedEmail {
  const copy = OTP_COPY[purpose];
  const html = layout({
    preheader: `${code} is your OpsIntel code. It expires in ${expiresInMinutes} minutes.`,
    eyebrow: copy.eyebrow,
    title: copy.title,
    body:
      paragraph(escapeHtml(copy.intro)) +
      codeBlock(code) +
      meta([
        ['expires in', `${expiresInMinutes} minutes`],
        ['single use', 'yes'],
      ]),
    footnote:
      "If you didn't request this code, you can safely ignore this email. Someone may have typed your address by mistake. Never share this code with anyone, including OpsIntel staff.",
  });
  const text = `${copy.title}\n\n${copy.intro}\n\nCode: ${code}\nExpires in ${expiresInMinutes} minutes.\n\nIf you didn't request this code, you can ignore this email.`;
  return { subject: copy.subject, text, html };
}

export function invitationEmail(options: {
  inviterName: string;
  teamName: string;
  acceptUrl: string;
  expiresInDays: number;
}): RenderedEmail {
  const inviter = escapeHtml(options.inviterName);
  const team = escapeHtml(options.teamName);
  const subject = `${options.inviterName} invited you to ${options.teamName} on OpsIntel`;
  const html = layout({
    preheader: `Join ${options.teamName} on OpsIntel. Set your password to get started.`,
    eyebrow: 'team invitation',
    title: `Join ${options.teamName} on OpsIntel`,
    body:
      paragraph(
        `<strong style="color:${COLORS.ink};">${inviter}</strong> invited you to join the <strong style="color:${COLORS.ink};">${team}</strong> workspace as a team member.`,
      ) +
      paragraph('Click the button below to create your password and sign in.') +
      button(options.acceptUrl, 'Accept invitation') +
      meta([
        ['workspace', options.teamName],
        ['role', 'team member'],
        ['link expires in', `${options.expiresInDays} days`],
      ]) +
      `<p style="margin:18px 0 0 0;font-size:12px;line-height:19px;color:${COLORS.faint};word-break:break-all;">Button not working? Paste this link into your browser:<br><a href="${escapeHtml(options.acceptUrl)}" style="color:${COLORS.green};">${escapeHtml(options.acceptUrl)}</a></p>`,
    footnote:
      "If you weren't expecting this invitation, you can ignore this email. No account is created until you accept.",
  });
  const text = `${options.inviterName} invited you to join ${options.teamName} on OpsIntel.\n\nAccept the invitation and set your password:\n${options.acceptUrl}\n\nThis link expires in ${options.expiresInDays} days.`;
  return { subject, text, html };
}
