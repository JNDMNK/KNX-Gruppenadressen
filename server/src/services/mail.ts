import nodemailer from 'nodemailer';
import type { SecretBox } from '../lib/crypto.js';
import type { Settings, StoredSmtp } from './settings.js';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  isConfigured(): boolean;
  send(msg: MailMessage): Promise<void>;
}

export class MailNotConfiguredError extends Error {
  constructor() {
    super('SMTP ist nicht konfiguriert');
    this.name = 'MailNotConfiguredError';
  }
}

export function buildTransportOptions(smtp: StoredSmtp, password: string | null) {
  return {
    host: smtp.host,
    port: smtp.port,
    secure: smtp.security === 'ssl',
    requireTLS: smtp.security === 'starttls',
    ignoreTLS: smtp.security === 'none',
    auth: smtp.username ? { user: smtp.username, pass: password ?? '' } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  };
}

/** Versendet Mails über die in der Datenbank gepflegten SMTP-Daten. */
export function createSmtpMailer(settings: Settings, box: SecretBox): Mailer {
  return {
    isConfigured: () => Boolean(settings.get('smtp')?.host),
    async send(msg) {
      const smtp = settings.get('smtp');
      if (!smtp?.host) throw new MailNotConfiguredError();
      const password = smtp.passwordEnc ? box.decrypt(smtp.passwordEnc) : null;
      const transport = nodemailer.createTransport(buildTransportOptions(smtp, password));
      try {
        await transport.sendMail({
          from: { name: smtp.fromName || 'GA-Planer', address: smtp.fromEmail },
          to: msg.to,
          subject: msg.subject,
          text: msg.text,
          html: msg.html,
        });
      } finally {
        transport.close();
      }
    },
  };
}

/** Für Tests: sammelt Mails im Speicher. */
export function createMemoryMailer(configured = true): Mailer & { outbox: MailMessage[] } {
  const outbox: MailMessage[] = [];
  return {
    outbox,
    isConfigured: () => configured,
    async send(msg) {
      if (!configured) throw new MailNotConfiguredError();
      outbox.push(msg);
    },
  };
}
