import nodemailer, { type Transporter } from 'nodemailer';
import type { Logger } from '@/lib/logger';

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

export class SmtpMailer implements Mailer {
  private readonly transporter: Transporter;

  constructor(
    opts: { host: string; port?: number; secure?: boolean; user?: string; pass?: string },
    private readonly from: string,
  ) {
    this.transporter = nodemailer.createTransport({
      host: opts.host,
      port: opts.port ?? 587,
      secure: opts.secure ?? false,
      auth: opts.user ? { user: opts.user, pass: opts.pass } : undefined,
    });
  }

  async send(message: MailMessage): Promise<void> {
    await this.transporter.sendMail({ from: this.from, ...message });
  }
}

/** Development only: prints emails (incl. links) to the log instead of sending. */
export class ConsoleMailer implements Mailer {
  constructor(private readonly logger: Logger) {}

  async send(message: MailMessage): Promise<void> {
    this.logger.info({ to: message.to, subject: message.subject }, `📧 [console mailer]\n${message.text}`);
  }
}
