import { createHmac, randomUUID } from 'node:crypto';
import { and, count, eq, isNull } from 'drizzle-orm';
import type { MfaMethod } from '@ga-planer/shared';
import type { Db } from '../db/index.js';
import { recoveryCodes, users, webauthnCredentials, type User } from '../db/schema.js';
import { safeEqual, sha256 } from '../lib/crypto.js';
import { generateRecoveryCode, normalizeRecoveryCode } from './totp.js';

export const MFA_COOKIE = 'gap_mfa';
export const WEBAUTHN_COOKIE = 'gap_webauthn';
/** Zeit für den zweiten Schritt nach korrektem Passwort */
export const MFA_TICKET_TTL_MS = 5 * 60 * 1000;
export const WEBAUTHN_CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const RECOVERY_CODE_COUNT = 10;

/**
 * Kleine signierte Token (HMAC-SHA256 mit APP_SECRET) für kurzlebige Cookies:
 * Login-Zwischenschritt und WebAuthn-Challenges. Format: <base64url(json)>.<mac>
 */
export function createSigner(appSecret: string, purpose: string) {
  const mac = (data: string) =>
    createHmac('sha256', `${appSecret}:${purpose}`).update(data).digest('base64url');
  return {
    sign(payload: Record<string, unknown>, ttlMs: number): string {
      const data = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + ttlMs })).toString(
        'base64url',
      );
      return `${data}.${mac(data)}`;
    },
    verify<T extends Record<string, unknown>>(token: string | undefined): T | null {
      if (!token) return null;
      const [data, sig] = token.split('.');
      if (!data || !sig || !safeEqual(sig, mac(data))) return null;
      try {
        const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as T & {
          exp?: number;
        };
        if (typeof payload.exp !== 'number' || payload.exp < Date.now()) return null;
        return payload;
      } catch {
        return null;
      }
    },
  };
}

export function passkeyCount(db: Db, userId: string): number {
  return (
    db
      .select({ n: count() })
      .from(webauthnCredentials)
      .where(eq(webauthnCredentials.userId, userId))
      .get()?.n ?? 0
  );
}

export function recoveryCodesLeft(db: Db, userId: string): number {
  return (
    db
      .select({ n: count() })
      .from(recoveryCodes)
      .where(and(eq(recoveryCodes.userId, userId), isNull(recoveryCodes.usedAt)))
      .get()?.n ?? 0
  );
}

/** Welche zweiten Faktoren hat der Nutzer? Leer = keine 2FA. */
export function mfaMethods(db: Db, user: User): MfaMethod[] {
  const methods: MfaMethod[] = [];
  if (user.totpEnabled) methods.push('totp');
  if (passkeyCount(db, user.id) > 0) methods.push('passkey');
  if (methods.length && recoveryCodesLeft(db, user.id) > 0) methods.push('recovery');
  return methods;
}

/** Erzeugt neue Wiederherstellungscodes (ersetzt alte) und liefert sie einmalig im Klartext. */
export function regenerateRecoveryCodes(db: Db, userId: string): string[] {
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, generateRecoveryCode);
  db.transaction((tx) => {
    tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId)).run();
    for (const code of codes) {
      tx.insert(recoveryCodes)
        .values({ id: randomUUID(), userId, codeHash: sha256(normalizeRecoveryCode(code)) })
        .run();
    }
  });
  return codes;
}

/** Verbraucht einen Wiederherstellungscode. */
export function consumeRecoveryCode(db: Db, userId: string, code: string): boolean {
  const hash = sha256(normalizeRecoveryCode(code));
  const res = db
    .update(recoveryCodes)
    .set({ usedAt: Date.now() })
    .where(
      and(
        eq(recoveryCodes.userId, userId),
        eq(recoveryCodes.codeHash, hash),
        isNull(recoveryCodes.usedAt),
      ),
    )
    .run();
  return res.changes === 1;
}

/** Entfernt alle zweiten Faktoren (Zurücksetzen durch Admin). */
export function resetMfa(db: Db, userId: string): void {
  db.transaction((tx) => {
    tx.update(users)
      .set({ totpEnabled: false, totpSecretEnc: null, totpLastStep: null, updatedAt: Date.now() })
      .where(eq(users.id, userId))
      .run();
    tx.delete(webauthnCredentials).where(eq(webauthnCredentials.userId, userId)).run();
    tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId)).run();
  });
}
