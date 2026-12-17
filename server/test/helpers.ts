import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createContext, type AppContext } from '../src/context.js';
import { createMemoryMailer, type MailMessage } from '../src/services/mail.js';
import { openDatabase, runMigrations } from '../src/db/index.js';
import { MIGRATIONS_DIR } from '../src/lib/paths.js';
import type { PushSender } from '../src/services/push.js';

export interface SentPush {
  endpoint: string;
  payload: { title: string; body: string; url: string; tag?: string };
}

export interface TestApp {
  app: FastifyInstance;
  ctx: AppContext;
  outbox: MailMessage[];
  /** Verschickte Push-Nachrichten (Fake-Versand) */
  pushes: SentPush[];
  /** HTTP-Status, den der Fake-Push-Dienst je Endpoint liefert (Standard 201) */
  pushStatus: Map<string, number>;
  close: () => Promise<void>;
}

export async function createTestApp(
  env: Record<string, string> = {},
  opts: { mailConfigured?: boolean } = {},
  overrides: { restart?: () => void } = {},
): Promise<TestApp> {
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
  const mailer = createMemoryMailer(opts.mailConfigured ?? true);
  const pushes: SentPush[] = [];
  const pushStatus = new Map<string, number>();
  const pushSender: PushSender = async (target, payload) => {
    const status = pushStatus.get(target.endpoint) ?? 201;
    if (status < 300) pushes.push({ endpoint: target.endpoint, payload: JSON.parse(payload) });
    return status;
  };
  const ctx = createContext(config, db, {
    mailer,
    pushSender,
    restart: overrides.restart ?? (() => {}),
  });
  const app = await buildApp(ctx, { webDir: null });
  await app.ready();
  return {
    app,
    ctx,
    outbox: mailer.outbox,
    pushes,
    pushStatus,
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

let ipCounter = 10;
/** Jeder Client bekommt eine eigene IP, damit Rate-Limits Tests nicht beeinflussen. */
export function nextIp(): string {
  ipCounter += 1;
  return `10.1.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`;
}

/** Extrahiert das Token aus einem Einladungs- oder Reset-Link. */
export function tokenFromLink(link: string): string {
  return link.split('/').pop()!;
}

/** Nimmt eine Einladung an und liefert den angemeldeten Client des neuen Nutzers. */
export async function acceptInvite(
  app: FastifyInstance,
  link: string,
  name = 'Neuer Nutzer',
  password = 'nutzer-passwort-1',
) {
  const c = await new TestClient(app, nextIp()).init();
  const res = await c.post(`/api/invitations/${tokenFromLink(link)}/accept`, { name, password });
  if (res.statusCode !== 201) throw new Error(`Annahme fehlgeschlagen: ${res.body}`);
  return c;
}

export interface CompanyFixture {
  companyId: string;
  admin: TestClient;
  adminId: string;
  member: TestClient;
  memberId: string;
}

/** Legt eine Firma mit Firmen-Admin und einem Mitglied an (über die echte API). */
export async function createCompanyFixture(
  app: FastifyInstance,
  superadmin: TestClient,
  name: string,
): Promise<CompanyFixture> {
  const slug = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const res = await superadmin.post('/api/admin/companies', {
    name,
    adminEmail: `admin@${slug}.test`,
  });
  if (res.statusCode !== 201) throw new Error(`Firma anlegen fehlgeschlagen: ${res.body}`);
  const { company, invitation } = res.json();
  const admin = await acceptInvite(app, invitation.link, `Admin ${name}`);
  const adminId = (await admin.get('/api/auth/me')).json().user.id;
  const inv = await admin.post('/api/company/invitations', { email: `member@${slug}.test` });
  if (inv.statusCode !== 201) throw new Error(`Einladung fehlgeschlagen: ${inv.body}`);
  const member = await acceptInvite(app, inv.json().link, `Mitglied ${name}`);
  const memberId = (await member.get('/api/auth/me')).json().user.id;
  return { companyId: company.id, admin, adminId, member, memberId };
}
