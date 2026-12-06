import { describe, expect, it } from 'vitest';
import { loginSchema, setupSchema } from './auth.js';

describe('auth schemas', () => {
  it('normalisiert E-Mail-Adressen', () => {
    const r = loginSchema.parse({ email: '  Max@Example.DE ', password: 'x' });
    expect(r.email).toBe('max@example.de');
  });

  it('lehnt zu kurze Passwörter beim Setup ab', () => {
    const r = setupSchema.safeParse({ name: 'Admin', email: 'a@b.de', password: 'kurz' });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0]?.message).toBe('password_too_short');
  });

  it('akzeptiert gültige Setup-Daten', () => {
    const r = setupSchema.safeParse({
      name: 'Admin',
      email: 'a@b.de',
      password: 'sehr-sicheres-pw',
    });
    expect(r.success).toBe(true);
  });
});
