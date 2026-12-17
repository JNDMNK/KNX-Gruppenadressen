import type { MailMessage } from './mail.js';

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

function layout(
  title: string,
  paragraphs: string[],
  button?: { label: string; url: string },
  footer?: string,
) {
  const body = paragraphs.map((p) => `<p style="margin:0 0 16px">${esc(p)}</p>`).join('');
  const btn = button
    ? `<p style="margin:24px 0"><a href="${esc(button.url)}" style="background:#1F4D3A;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:600;display:inline-block">${esc(button.label)}</a></p>
       <p style="margin:0 0 16px;font-size:13px;color:#4a5d52">Falls der Button nicht funktioniert, diesen Link im Browser öffnen:<br><a href="${esc(button.url)}" style="color:#1f5e43;word-break:break-all">${esc(button.url)}</a></p>`
    : '';
  const foot = footer
    ? `<p style="margin:24px 0 0;font-size:12px;color:#4a5d52">${esc(footer)}</p>`
    : '';
  return `<!doctype html><html lang="de"><body style="margin:0;background:#f4f7f5;font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#13221a">
<div style="max-width:560px;margin:0 auto;padding:24px">
<div style="background:#163829;color:#e3efe7;padding:16px 20px;border-radius:10px 10px 0 0;font-weight:700;font-size:18px">GA-Planer</div>
<div style="background:#ffffff;border:1px solid #d4dfd8;border-top:0;padding:24px 20px;border-radius:0 0 10px 10px">
<h1 style="font-size:20px;margin:0 0 16px">${esc(title)}</h1>${body}${btn}${foot}
</div></div></body></html>`;
}

function text(title: string, paragraphs: string[], link?: string, footer?: string) {
  return [
    title,
    '',
    ...paragraphs.flatMap((p) => [p, '']),
    ...(link ? [link, ''] : []),
    ...(footer ? [footer] : []),
  ].join('\n');
}

const fmt = (ms: number) =>
  new Intl.DateTimeFormat('de-DE', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: process.env.TZ || 'Europe/Berlin',
  }).format(ms);

export function invitationMail(opts: {
  to: string;
  link: string;
  inviterName: string | null;
  companyName: string | null;
  expiresAt: number;
}): MailMessage {
  const title = opts.companyName ? `Einladung zu ${opts.companyName}` : 'Einladung zum GA-Planer';
  const who = opts.inviterName ? `${opts.inviterName} hat dich` : 'Du wurdest';
  const where = opts.companyName ? ` in die Firma „${opts.companyName}“` : '';
  const paragraphs = [
    `${who}${where} zum GA-Planer eingeladen – der Web-App zur Planung von KNX-Gruppenadressen.`,
    'Über den folgenden Link legst du deinen Namen und dein Passwort fest. Anschließend kannst du direkt eine Zwei-Faktor-Anmeldung oder einen Passkey einrichten.',
  ];
  const footer = `Der Link ist einmalig und gültig bis ${fmt(opts.expiresAt)}. Wenn du diese Einladung nicht erwartet hast, kannst du die E-Mail ignorieren.`;
  return {
    to: opts.to,
    subject: title,
    text: text(title, paragraphs, opts.link, footer),
    html: layout(title, paragraphs, { label: 'Einladung annehmen', url: opts.link }, footer),
  };
}

export function passwordResetMail(opts: {
  to: string;
  name: string;
  link: string;
  expiresAt: number;
}): MailMessage {
  const title = 'Passwort zurücksetzen';
  const paragraphs = [
    `Hallo ${opts.name},`,
    'für dein Konto beim GA-Planer wurde das Zurücksetzen des Passworts angefordert. Über den folgenden Link kannst du ein neues Passwort festlegen.',
  ];
  const footer = `Der Link ist einmalig und gültig bis ${fmt(opts.expiresAt)}. Wenn du das nicht angefordert hast, ignoriere diese E-Mail – dein Passwort bleibt unverändert.`;
  return {
    to: opts.to,
    subject: 'GA-Planer: Passwort zurücksetzen',
    text: text(title, paragraphs, opts.link, footer),
    html: layout(title, paragraphs, { label: 'Neues Passwort festlegen', url: opts.link }, footer),
  };
}

export function testMail(to: string, publicUrl: string): MailMessage {
  const title = 'Testmail';
  const paragraphs = [
    'Diese Testmail bestätigt, dass die SMTP-Einstellungen des GA-Planers funktionieren.',
    `Server: ${publicUrl}`,
  ];
  return {
    to,
    subject: 'GA-Planer: Testmail',
    text: text(title, paragraphs),
    html: layout(title, paragraphs),
  };
}

const day = (ms: number) =>
  new Intl.DateTimeFormat('de-DE', {
    dateStyle: 'medium',
    timeZone: process.env.TZ || 'Europe/Berlin',
  }).format(ms);

/** Bestätigung der Selbst-Registrierung (Testversion) */
export function registrationMail(opts: {
  to: string;
  name: string;
  link: string;
  trialDays: number;
  expiresAt: number;
}): MailMessage {
  const title = 'Testversion bestätigen';
  const paragraphs = [
    `Hallo ${opts.name},`,
    `vielen Dank für dein Interesse am GA-Planer. Über den folgenden Link bestätigst du deine E-Mail-Adresse und legst dein Passwort fest. Danach kannst du den GA-Planer ${opts.trialDays} Tage lang mit allen Funktionen testen.`,
  ];
  const footer = `Der Link ist gültig bis ${fmt(opts.expiresAt)}. Wenn du dich nicht registriert hast, ignoriere diese E-Mail.`;
  return {
    to: opts.to,
    subject: 'GA-Planer: Testversion bestätigen',
    text: text(title, paragraphs, opts.link, footer),
    html: layout(title, paragraphs, { label: 'Bestätigen und loslegen', url: opts.link }, footer),
  };
}

/** Hinweis an die Server-Admins (Anfragen, neue Testversionen) */
export function adminNoticeMail(opts: {
  to: string;
  subject: string;
  paragraphs: string[];
  link: string;
  linkLabel: string;
}): MailMessage {
  return {
    to: opts.to,
    subject: `GA-Planer: ${opts.subject}`,
    text: text(opts.subject, opts.paragraphs, opts.link),
    html: layout(opts.subject, opts.paragraphs, { label: opts.linkLabel, url: opts.link }),
  };
}

/** Erinnerung an den Ablauf der Lizenz bzw. Testversion */
export function licenseReminderMail(opts: {
  to: string;
  name: string;
  companyName: string;
  trial: boolean;
  until: number;
  daysLeft: number;
  link: string;
}): MailMessage {
  const what = opts.trial ? 'Die Testversion' : 'Die Lizenz';
  const title = `${what} läuft bald ab`;
  const paragraphs = [
    `Hallo ${opts.name},`,
    `${what} für „${opts.companyName}“ läuft am ${day(opts.until)} ab (noch ${opts.daysLeft} ${opts.daysLeft === 1 ? 'Tag' : 'Tage'}).`,
    'Danach lassen sich die Projekte weiter ansehen, aber nicht mehr bearbeiten. Es werden keine Daten gelöscht. Unter „Firma → Lizenz“ kannst du eine Lizenz anfragen.',
  ];
  return {
    to: opts.to,
    subject: `GA-Planer: ${title}`,
    text: text(title, paragraphs, opts.link),
    html: layout(title, paragraphs, { label: 'Lizenz anfragen', url: opts.link }),
  };
}

/** Antwort des Supports an den Nutzer */
export function supportReplyMail(opts: {
  to: string;
  name: string;
  subject: string;
  body: string;
  link: string;
}): MailMessage {
  const title = 'Antwort auf deine Support-Anfrage';
  const paragraphs = [
    `Hallo ${opts.name},`,
    `zu deiner Anfrage „${opts.subject}“ gibt es eine Antwort:`,
    opts.body.length > 1500 ? `${opts.body.slice(0, 1500)} …` : opts.body,
  ];
  return {
    to: opts.to,
    subject: `GA-Planer: ${title}`,
    text: text(title, paragraphs, opts.link),
    html: layout(title, paragraphs, { label: 'Anfrage öffnen', url: opts.link }),
  };
}
