import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createContext } from '../src/context.js';
import { openDatabase, runMigrations } from '../src/db/index.js';
import { MIGRATIONS_DIR } from '../src/lib/paths.js';

export interface TestApp {
  app: FastifyInstance;
  close: () => Promise<void>;
}

export async function createTestApp(env: Record<string, string> = {}): Promise<TestApp> {
  const dataDir = mkdtempSync(join(tmpdir(), 'ga-planer-test-'));
  const { config } = loadConfig({
    NODE_ENV: 'test',
    DATA_DIR: dataDir,
    APP_SECRET: 'test-secret-test-secret-test-secret-1234',
    PUBLIC_URL: 'https://ga.example.test',
    ...env,
  });
  config.argon2 = { memoryCost: 1024, timeCost: 2, parallelism: 1 };
  config.databaseFile = ':memory:';
  const { db, close } = openDatabase(':memory:');
  runMigrations(db, MIGRATIONS_DIR);
  const app = await buildApp(createContext(config, db), { webDir: null });
  await app.ready();
  return {
    app,
    close: async () => {
      await app.close();
      close();
    },
  };
}

/** Kleiner Client, der Cookies und CSRF-Token wie ein Browser mitführt. */
export class TestClient {
  private cookies = new Map<string, string>();
  csrf = '';

  constructor(
    private readonly app: FastifyInstance,
    private readonly ip = '10.0.0.1',
  ) {}

  private store(res: LightMyRequestResponse) {
    for (const c of res.cookies) {
      if (
        c.value === '' ||
        (c.maxAge !== undefined && c.maxAge <= 0) ||
        (c.expires && c.expires.getTime() < Date.now())
      ) {
        this.cookies.delete(c.name);
      } else {
        this.cookies.set(c.name, c.value);
      }
    }
  }

  private cookieHeader() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  async init(): Promise<this> {
    const res = await this.get('/api/auth/me');
    this.csrf = res.json().csrfToken;
    return this;
  }

  async request(
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    url: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    const res = await this.app.inject({
      method,
      url,
      remoteAddress: this.ip,
      headers: {
        cookie: this.cookieHeader(),
        ...(method !== 'GET' && this.csrf ? { 'x-csrf-token': this.csrf } : {}),
        ...headers,
      },
      ...(body !== undefined ? { payload: body as object } : {}),
    });
    this.store(res);
    return res;
  }

  get(url: string) {
    return this.request('GET', url);
  }
  post(url: string, body?: unknown) {
    return this.request('POST', url, body ?? {});
  }
  patch(url: string, body?: unknown) {
    return this.request('PATCH', url, body ?? {});
  }
  delete(url: string) {
    return this.request('DELETE', url);
  }
}

export const ADMIN = {
  name: 'Server Admin',
  email: 'admin@example.test',
  password: 'admin-passwort-123',
};

export async function setupAdmin(app: FastifyInstance): Promise<TestClient> {
  const client = await new TestClient(app).init();
  const res = await client.post('/api/setup', ADMIN);
  if (res.statusCode !== 201) throw new Error(`Setup fehlgeschlagen: ${res.body}`);
  return client;
}
