import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { webauthnCredentials, type User, type WebauthnCredential } from '../db/schema.js';
import { badRequest } from '../lib/errors.js';
import { cookieOptions } from '../plugins/auth.js';
import { createSigner, WEBAUTHN_CHALLENGE_TTL_MS, WEBAUTHN_COOKIE } from './mfa.js';

type ChallengeKind = 'register' | 'login' | 'mfa';
interface ChallengePayload extends Record<string, unknown> {
  c: string;
  k: ChallengeKind;
  u?: string;
}

/** WebAuthn-Hilfen (Passkeys): Optionen erzeugen, Challenge im signierten Cookie, Antworten prüfen. */
export function createWebauthn(app: FastifyInstance) {
  const { config, db } = app.ctx;
  const signer = createSigner(config.appSecret, 'webauthn');
  const rpName = 'GA-Planer';

  function storeChallenge(reply: FastifyReply, payload: ChallengePayload) {
    reply.setCookie(
      WEBAUTHN_COOKIE,
      signer.sign(payload, WEBAUTHN_CHALLENGE_TTL_MS),
      cookieOptions(Math.floor(WEBAUTHN_CHALLENGE_TTL_MS / 1000)),
    );
  }

  /** Liest und verbraucht die Challenge (nur einmal verwendbar). */
  function takeChallenge(
    req: FastifyRequest,
    reply: FastifyReply,
    kind: ChallengeKind,
    userId?: string,
  ): string {
    const p = signer.verify<ChallengePayload>(req.cookies[WEBAUTHN_COOKIE]);
    reply.clearCookie(WEBAUTHN_COOKIE, { path: '/' });
    if (!p || p.k !== kind || (userId !== undefined && p.u !== userId)) {
      throw badRequest('passkey_challenge_invalid');
    }
    return p.c;
  }

  const listForUser = (userId: string) =>
    db.select().from(webauthnCredentials).where(eq(webauthnCredentials.userId, userId)).all();

  return {
    async registrationOptions(reply: FastifyReply, user: User) {
      const existing = listForUser(user.id);
      const options = await generateRegistrationOptions({
        rpName,
        rpID: config.rpId,
        userName: user.email,
        userDisplayName: user.name,
        userID: new TextEncoder().encode(user.id),
        attestationType: 'none',
        excludeCredentials: existing.map((c) => ({ id: c.id, transports: c.transports })),
        authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
      });
      storeChallenge(reply, { c: options.challenge, k: 'register', u: user.id });
      return options;
    },

    async verifyRegistration(
      req: FastifyRequest,
      reply: FastifyReply,
      user: User,
      response: unknown,
    ) {
      const expectedChallenge = takeChallenge(req, reply, 'register', user.id);
      let result;
      try {
        result = await verifyRegistrationResponse({
          response: response as RegistrationResponseJSON,
          expectedChallenge,
          expectedOrigin: config.origin,
          expectedRPID: config.rpId,
          requireUserVerification: false,
        });
      } catch (err) {
        req.log.warn({ err }, 'Passkey-Registrierung abgelehnt');
        throw badRequest('passkey_invalid');
      }
      if (!result.verified) throw badRequest('passkey_invalid');
      const info = result.registrationInfo;
      const provider = info.passkeyProviderMetadata?.friendlyNames;
      return {
        id: info.credential.id,
        publicKey: Buffer.from(info.credential.publicKey).toString('base64url'),
        counter: info.credential.counter,
        transports: (info.credential.transports ?? []) as string[],
        backedUp: info.credentialBackedUp,
        providerName: provider ? (provider['de-DE'] ?? provider['en-US'] ?? null) : null,
      };
    },

    /** Optionen für die Anmeldung: mit userId = zweiter Faktor, ohne = Login nur mit Passkey */
    async authenticationOptions(reply: FastifyReply, userId?: string) {
      const allow = userId
        ? listForUser(userId).map((c) => ({ id: c.id, transports: c.transports }))
        : undefined;
      const options = await generateAuthenticationOptions({
        rpID: config.rpId,
        allowCredentials: allow,
        userVerification: userId ? 'preferred' : 'required',
      });
      storeChallenge(reply, {
        c: options.challenge,
        k: userId ? 'mfa' : 'login',
        ...(userId ? { u: userId } : {}),
      });
      return options;
    },

    /** Prüft eine Anmeldung und liefert den verwendeten Passkey. */
    async verifyAuthentication(
      req: FastifyRequest,
      reply: FastifyReply,
      response: unknown,
      userId?: string,
    ): Promise<WebauthnCredential> {
      const expectedChallenge = takeChallenge(req, reply, userId ? 'mfa' : 'login', userId);
      const res = response as AuthenticationResponseJSON;
      const cred =
        typeof res?.id === 'string'
          ? db.select().from(webauthnCredentials).where(eq(webauthnCredentials.id, res.id)).get()
          : undefined;
      if (!cred || (userId && cred.userId !== userId)) throw badRequest('passkey_unknown');
      let result;
      try {
        result = await verifyAuthenticationResponse({
          response: res,
          expectedChallenge,
          expectedOrigin: config.origin,
          expectedRPID: config.rpId,
          credential: {
            id: cred.id,
            publicKey: Buffer.from(cred.publicKey, 'base64url'),
            counter: cred.counter,
            transports: cred.transports,
          },
          requireUserVerification: !userId,
        });
      } catch (err) {
        req.log.warn({ err }, 'Passkey-Anmeldung abgelehnt');
        throw badRequest('passkey_invalid');
      }
      if (!result.verified) throw badRequest('passkey_invalid');
      db.update(webauthnCredentials)
        .set({
          counter: result.authenticationInfo.newCounter,
          backedUp: result.authenticationInfo.credentialBackedUp,
          lastUsedAt: Date.now(),
        })
        .where(eq(webauthnCredentials.id, cred.id))
        .run();
      return cred;
    },
  };
}

export type Webauthn = ReturnType<typeof createWebauthn>;
