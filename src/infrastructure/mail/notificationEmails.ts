import type { Language, NotificationType } from '@/shared';
import type { Mailer } from './mailer';

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

type EmailType = Extract<
  NotificationType,
  'ACCESS_REQUEST_RECEIVED' | 'ACCESS_REQUEST_APPROVED' | 'ACCESS_REQUEST_REJECTED' | 'ACCESS_REVOKED'
>;
export const EMAIL_NOTIFICATION_TYPES: ReadonlySet<NotificationType> = new Set<EmailType>([
  'ACCESS_REQUEST_RECEIVED',
  'ACCESS_REQUEST_APPROVED',
  'ACCESS_REQUEST_REJECTED',
  'ACCESS_REVOKED',
]);

const COPY: Record<EmailType, Record<Language, { subject: string; body: (actor: string) => string; cta: string; path: string }>> = {
  ACCESS_REQUEST_RECEIVED: {
    gu: { subject: 'નવી બાયોડેટા વિનંતી', body: (a) => `${a} એ તમારો બાયોડેટા જોવા માટે વિનંતી મોકલી છે.`, cta: 'વિનંતી જુઓ', path: '/requests?tab=received' },
    en: { subject: 'New biodata request', body: (a) => `${a} has requested access to your biodata.`, cta: 'View request', path: '/requests?tab=received' },
  },
  ACCESS_REQUEST_APPROVED: {
    gu: { subject: 'તમારી વિનંતી સ્વીકારાઈ', body: (a) => `${a} એ તમારી બાયોડેટા વિનંતી સ્વીકારી છે.`, cta: 'બાયોડેટા જુઓ', path: '/requests?tab=sent' },
    en: { subject: 'Your request was approved', body: (a) => `${a} approved your biodata request.`, cta: 'View biodata', path: '/requests?tab=sent' },
  },
  ACCESS_REQUEST_REJECTED: {
    gu: { subject: 'વિનંતી અંગે અપડેટ', body: (a) => `${a} એ હાલ તમારી બાયોડેટા વિનંતી સ્વીકારી નથી.`, cta: 'વિગતો જુઓ', path: '/requests?tab=sent' },
    en: { subject: 'Update on your request', body: (a) => `${a} declined your biodata request.`, cta: 'View details', path: '/requests?tab=sent' },
  },
  ACCESS_REVOKED: {
    gu: { subject: 'બાયોડેટા ઍક્સેસ પાછો ખેંચાયો', body: (a) => `${a} એ તમને આપેલ બાયોડેટા ઍક્સેસ પાછો ખેંચી લીધો છે.`, cta: 'વિગતો જુઓ', path: '/requests?tab=sent' },
    en: { subject: 'Biodata access withdrawn', body: (a) => `${a} has withdrawn your access to their biodata.`, cta: 'View details', path: '/requests?tab=sent' },
  },
};

/** Optional email channel for important notifications (respects the user's opt-out). */
export class NotificationEmails {
  constructor(
    private readonly mailer: Mailer,
    private readonly appName: string,
    private readonly webAppUrl: string,
  ) {}

  async send(to: { email: string; name: string; lang: Language }, type: NotificationType, actorName: string): Promise<void> {
    if (!EMAIL_NOTIFICATION_TYPES.has(type)) return;
    const c = COPY[type as EmailType][to.lang];
    const link = `${this.webAppUrl}${c.path}`;
    const greeting = to.lang === 'gu' ? `નમસ્તે ${to.name},` : `Hello ${to.name},`;
    const body = c.body(actorName);
    const html = `<!doctype html><html><body style="margin:0;background:#f7f3ef;font-family:'Noto Sans Gujarati','Noto Sans',Arial,sans-serif;color:#2b1d1d">
<table role="presentation" width="100%"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:520px;background:#fff;border-radius:12px;padding:32px">
<tr><td style="font-size:22px;font-weight:700;color:#9f1239;padding-bottom:16px">${esc(this.appName)}</td></tr>
<tr><td style="font-size:16px;line-height:1.7"><p>${esc(greeting)}</p><p>${esc(body)}</p>
<p style="padding:12px 0"><a href="${esc(link)}" style="background:#9f1239;color:#fff;text-decoration:none;padding:12px 24px;border-radius:8px;display:inline-block;font-weight:600">${esc(c.cta)}</a></p>
</td></tr></table></td></tr></table></body></html>`;
    await this.mailer.send({
      to: to.email,
      subject: `${c.subject} — ${this.appName}`,
      html,
      text: [greeting, '', body, '', `${c.cta}: ${link}`].join('\n'),
    });
  }
}
