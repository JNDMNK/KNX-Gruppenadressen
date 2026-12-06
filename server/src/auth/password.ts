import argon2 from 'argon2';
import type { AppConfig } from '../config.js';

export function createPasswordHasher(cfg: AppConfig['argon2']) {
  return {
    hash: (password: string) =>
      argon2.hash(password, {
        type: argon2.argon2id,
        memoryCost: cfg.memoryCost,
        timeCost: cfg.timeCost,
        parallelism: cfg.parallelism,
      }),
    verify: async (hash: string, password: string) => {
      try {
        return await argon2.verify(hash, password);
      } catch {
        return false;
      }
    },
  };
}

export type PasswordHasher = ReturnType<typeof createPasswordHasher>;
