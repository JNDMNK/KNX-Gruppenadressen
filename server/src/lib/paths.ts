import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
/** server/ (sowohl aus src/ als auch aus dist/ heraus) */
export const SERVER_ROOT = resolve(here, '..', '..');
export const MIGRATIONS_DIR = resolve(SERVER_ROOT, 'drizzle');
export const WEB_BUILD_DIR = resolve(SERVER_ROOT, '..', 'web', 'build');
