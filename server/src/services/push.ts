import { and, eq, inArray } from 'drizzle-orm';
import * as webpush from 'web-push';
import type { AppContext } from '../context.js';
import { pushSubscriptions, users } from '../db/schema.js';

/** Gespeicherte VAPID-Schlüssel; der private Schlüssel liegt nur verschlüsselt vor. */
export interface StoredVapid {
  publicKey: string;
  privateKeyEnc: string;
}

export interface PushTarget {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface PushPayload {
  title: string;
  body: string;
  /** Relativer Pfad, der beim Antippen geöffnet wird */
  url: string;
  /** Gleiche Tags ersetzen sich auf dem Gerät */
  tag?: string;
}

/** Versand eines einzelnen Push (für Tests austauschbar). Liefert den HTTP-Status. */
export type PushSender = (
  target: PushTarget,
  payload: string,
  vapid: { subject: string; publicKey: string; privateKey: string },
) => Promise<number>;

export const webPushSender: PushSender = async (target, payload, vapid) => {
  try {
    const res = await webpush.sendNotification(target, payload, {
      vapidDetails: vapid,
      TTL: 24 * 60 * 60,
      urgency: 'normal',
    });
    return res.statusCode;
  } catch (err) {
    if (err instanceof webpush.WebPushError) return err.statusCode;
    throw err;
  }
};

/** Öffentlicher VAPID-Schlüssel; wird beim ersten Abruf erzeugt. */
export function vapidKeys(ctx: AppContext): { publicKey: string; privateKey: string } {
  const stored = ctx.settings.get('vapid');
  if (stored) {
    return { publicKey: stored.publicKey, privateKey: ctx.secretBox.decrypt(stored.privateKeyEnc) };
  }
  const keys = webpush.generateVAPIDKeys();
  ctx.settings.set('vapid', {
    publicKey: keys.publicKey,
    privateKeyEnc: ctx.secretBox.encrypt(keys.privateKey),
  });
  return keys;
}

/** VAPID verlangt eine Kontaktadresse (https-URL oder mailto). */
function vapidSubject(ctx: AppContext): string {
  if (ctx.config.publicUrl.startsWith('https://')) return ctx.config.publicUrl;
  const from = ctx.settings.get('smtp')?.fromEmail;
  return `mailto:${from || 'admin@ga-planer.invalid'}`;
}

/**
 * Schickt einen Push an alle Geräte der angegebenen Nutzer. Abgelaufene Abos (404/410)
 * werden gelöscht. Liefert die Zahl der zugestellten Nachrichten.
 */
export async function pushToUsers(
  ctx: AppContext,
  userIds: string[],
  payload: PushPayload,
  log: (err: unknown) => void,
): Promise<number> {
  if (userIds.length === 0) return 0;
  const subs = ctx.db
    .select()
    .from(pushSubscriptions)
    .where(inArray(pushSubscriptions.userId, userIds))
    .all();
  if (subs.length === 0) return 0;
  const keys = vapidKeys(ctx);
  const vapid = { subject: vapidSubject(ctx), ...keys };
  const body = JSON.stringify(payload);
  let sent = 0;
  for (const s of subs) {
    try {
      const status = await ctx.pushSender(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        body,
        vapid,
      );
      if (status === 404 || status === 410) {
        ctx.db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id)).run();
      } else if (status >= 200 && status < 300) {
        sent++;
      } else {
        log(new Error(`Push abgelehnt: HTTP ${status}`));
      }
    } catch (err) {
      log(err);
    }
  }
  return sent;
}

export function activeAdminIds(ctx: AppContext): string[] {
  return ctx.db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, 'superadmin'), eq(users.disabled, false)))
    .all()
    .map((u) => u.id);
}

export async function pushToAdmins(
  ctx: AppContext,
  payload: PushPayload,
  log: (err: unknown) => void,
): Promise<number> {
  return pushToUsers(ctx, activeAdminIds(ctx), payload, log);
}
