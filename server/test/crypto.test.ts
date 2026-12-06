import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SecretBox } from '../src/lib/crypto.js';
import { resolveAppSecret } from '../src/config.js';

describe('SecretBox', () => {
  it('ver- und entschlüsselt', () => {
    const box = new SecretBox('a'.repeat(40));
    const enc = box.encrypt('geheim');
    expect(enc).not.toContain('geheim');
    expect(box.decrypt(enc)).toBe('geheim');
  });

  it('scheitert mit falschem Schlüssel', () => {
    const enc = new SecretBox('a'.repeat(40)).encrypt('geheim');
    expect(() => new SecretBox('b'.repeat(40)).decrypt(enc)).toThrow();
  });
});

describe('APP_SECRET', () => {
  it('erzeugt und speichert ein Secret, wenn keines gesetzt ist', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gap-secret-'));
    const first = resolveAppSecret(undefined, dir);
    expect(first.warning?.generated).toBe(true);
    expect(readFileSync(join(dir, 'app_secret'), 'utf8').trim()).toBe(first.secret);
    const second = resolveAppSecret(undefined, dir);
    expect(second.secret).toBe(first.secret);
    expect(second.warning?.generated).toBe(false);
  });

  it('lehnt zu kurze Secrets ab', () => {
    expect(() => resolveAppSecret('kurz', '/tmp')).toThrow();
  });
});
