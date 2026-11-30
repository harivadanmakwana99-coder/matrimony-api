import type { Language } from '@/shared';
import type { Mailer, MailMessage } from './mailer';

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

interface Copy {
  subject: string;
  greeting: (name: string) => string;
  body: string;
  cta: string;
  footer: string;
}

type Template = 'verifyEmail' | 'resetPassword' | 'passwordChanged';

const COPY: Record<Template, Record<Language, Copy>> = {
  verifyEmail: {
    gu: {
      subject: 'તમારું ઇમેઇલ સરનામું ચકાસો',
      greeting: (n) => `નમસ્તે ${n},`,
      body: 'નોંધણી કરવા બદલ આભાર. તમારું ઇમેઇલ સરનામું ચકાસવા માટે નીચેના બટન પર ક્લિક કરો.',
      cta: 'ઇમેઇલ ચકાસો',
      footer: 'જો તમે આ એકાઉન્ટ બનાવ્યું ન હોય, તો આ ઇમેઇલને અવગણો.',
    },
    en: {
      subject: 'Verify your email address',
      greeting: (n) => `Hello ${n},`,
      body: 'Thank you for registering. Please click the button below to verify your email address.',
      cta: 'Verify email',
      footer: "If you didn't create this account, you can ignore this email.",
    },
  },
  resetPassword: {
    gu: {
      subject: 'પાસવર્ડ રીસેટ કરો',
      greeting: (n) => `નમસ્તે ${n},`,
      body: 'અમને તમારો પાસવર્ડ રીસેટ કરવાની વિનંતી મળી છે. નવો પાસવર્ડ સેટ કરવા નીચેના બટન પર ક્લિક કરો.',
      cta: 'પાસવર્ડ રીસેટ કરો',
      footer: 'જો તમે આ વિનંતી ન કરી હોય, તો આ ઇમેઇલને અવગણો — તમારો પાસવર્ડ બદલાશે નહીં.',
    },
    en: {
      subject: 'Reset your password',
      greeting: (n) => `Hello ${n},`,
      body: 'We received a request to reset your password. Click the button below to choose a new one.',
      cta: 'Reset password',
      footer: "If you didn't request this, ignore this email — your password won't change.",
    },
  },
  passwordChanged: {
    gu: {
      subject: 'તમારો પાસવર્ડ બદલાયો છે',
      greeting: (n) => `નમસ્તે ${n},`,
      body: 'તમારા એકાઉન્ટનો પાસવર્ડ હમણાં બદલાયો છે અને બધા ઉપકરણોમાંથી લોગઆઉટ કરવામાં આવ્યા છે.',
      cta: 'લોગિન કરો',
      footer: 'જો આ ફેરફાર તમે ન કર્યો હોય, તો તરત જ અમારો સંપર્ક કરો.',
    },
    en: {
      subject: 'Your password was changed',
      greeting: (n) => `Hello ${n},`,
      body: 'The password for your account was just changed and all devices were signed out.',
      cta: 'Log in',
      footer: "If you didn't make this change, contact us immediately.",
    },
  },
};

function render(appName: string, copy: Copy, name: string, link: string, expiryNote?: string): MailMessage & { to: '' } {
  const html = `<!doctype html><html><body style="margin:0;background:#f7f3ef;font-family:'Noto Sans Gujarati','Noto Sans',Arial,sans-serif;color:#2b1d1d">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:520px;background:#fff;border-radius:12px;padding:32px">
<tr><td style="font-size:22px;font-weight:700;color:#9f1239;padding-bottom:16px">${escapeHtml(appName)}</td></tr>
<tr><td style="font-size:16px;line-height:1.7">
<p>${escapeHtml(copy.greeting(name))}</p>
<p>${escapeHtml(copy.body)}</p>
<p style="padding:12px 0"><a href="${escapeHtml(link)}" style="background:#9f1239;color:#fff;text-decoration:none;padding:12px 24px;border-radius:8px;display:inline-block;font-weight:600">${escapeHtml(copy.cta)}</a></p>
${expiryNote ? `<p style="color:#6b5b5b;font-size:14px">${escapeHtml(expiryNote)}</p>` : ''}
<p style="color:#6b5b5b;font-size:14px">${escapeHtml(copy.footer)}</p>
</td></tr></table></td></tr></table></body></html>`;
  const text = [copy.greeting(name), '', copy.body, '', `${copy.cta}: ${link}`, expiryNote ?? '', '', copy.footer].join('\n');
  return { to: '', subject: `${copy.subject} — ${appName}`, html, text };
}

export class AuthEmails {
  constructor(
    private readonly mailer: Mailer,
    private readonly appName: string,
    private readonly webAppUrl: string,
  ) {}

  sendVerifyEmail(to: { email: string; name: string; lang: Language }, token: string, ttlHours: number) {
    const link = `${this.webAppUrl}/verify-email?token=${encodeURIComponent(token)}`;
    const note = to.lang === 'gu' ? `આ લિંક ${ttlHours} કલાકમાં સમાપ્ત થશે.` : `This link expires in ${ttlHours} hours.`;
    return this.send(to, 'verifyEmail', link, note);
  }

  sendResetPassword(to: { email: string; name: string; lang: Language }, token: string, ttlMinutes: number) {
    const link = `${this.webAppUrl}/reset-password?token=${encodeURIComponent(token)}`;
    const note = to.lang === 'gu' ? `આ લિંક ${ttlMinutes} મિનિટમાં સમાપ્ત થશે.` : `This link expires in ${ttlMinutes} minutes.`;
    return this.send(to, 'resetPassword', link, note);
  }

  sendPasswordChanged(to: { email: string; name: string; lang: Language }) {
    return this.send(to, 'passwordChanged', `${this.webAppUrl}/login`);
  }

  private send(to: { email: string; name: string; lang: Language }, t: Template, link: string, note?: string) {
    const msg = render(this.appName, COPY[t][to.lang], to.name, link, note);
    return this.mailer.send({ ...msg, to: to.email });
  }
}
