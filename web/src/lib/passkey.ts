import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import { ApiFailure, apiPost } from './api';
import { t } from './i18n';

export const passkeysSupported = (): boolean =>
  typeof window !== 'undefined' && browserSupportsWebAuthn();

/** Fehler des Browsers (Abbruch, nicht unterstützt) in eine ApiFailure übersetzen */
function wrap(err: unknown): never {
  if (err instanceof ApiFailure) throw err;
  const name = (err as { name?: string })?.name;
  if (name === 'NotAllowedError' || name === 'AbortError')
    throw new ApiFailure(0, 'passkey_cancelled', t('errors.passkey_cancelled'));
  // Seite läuft unter einer anderen Domain/IP als PUBLIC_URL
  if (name === 'SecurityError')
    throw new ApiFailure(0, 'passkey_domain', t('errors.passkey_domain'));
  if (name === 'InvalidStateError')
    throw new ApiFailure(0, 'passkey_exists', t('errors.passkey_exists'));
  throw new ApiFailure(0, 'passkey_invalid', t('errors.passkey_invalid'));
}

/** Passkey-Anmeldung: Optionen holen, Browser fragen, Antwort an den Server senden */
export async function authenticateWithPasskey<T>(
  optionsPath: string,
  verifyPath: string,
): Promise<T> {
  if (!passkeysSupported())
    throw new ApiFailure(0, 'passkey_unsupported', t('errors.passkey_unsupported'));
  const optionsJSON = await apiPost<PublicKeyCredentialRequestOptionsJSON>(optionsPath);
  let response;
  try {
    response = await startAuthentication({ optionsJSON });
  } catch (err) {
    wrap(err);
  }
  return apiPost<T>(verifyPath, { response });
}

export async function registerPasskey(
  name?: string,
): Promise<{ ok: true; recoveryCodes?: string[] }> {
  if (!passkeysSupported())
    throw new ApiFailure(0, 'passkey_unsupported', t('errors.passkey_unsupported'));
  const optionsJSON = await apiPost<PublicKeyCredentialCreationOptionsJSON>(
    '/api/profile/passkeys/options',
  );
  let response;
  try {
    response = await startRegistration({ optionsJSON });
  } catch (err) {
    wrap(err);
  }
  return apiPost('/api/profile/passkeys', { response, ...(name ? { name } : {}) });
}
