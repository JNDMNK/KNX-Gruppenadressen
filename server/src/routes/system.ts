import type { FastifyInstance } from 'fastify';
import type { HealthResponse, StatusResponse } from '@ga-planer/shared';
import { users } from '../db/schema.js';
import { APP_VERSION } from '../lib/version.js';
import { licenseSettings } from '../services/license.js';

export function isSetupRequired(app: FastifyInstance): boolean {
  return !app.ctx.db.select({ id: users.id }).from(users).limit(1).get();
}

export default async function systemRoutes(app: FastifyInstance) {
  app.get('/api/health', async (): Promise<HealthResponse> => {
    // Einfache DB-Abfrage, damit der Healthcheck auch eine kaputte DB erkennt
    app.ctx.db.$client.prepare('select 1').get();
    return { status: 'ok', version: APP_VERSION, uptime: Math.round(process.uptime()) };
  });

  app.get('/api/status', async (): Promise<StatusResponse> => ({
    setupRequired: isSetupRequired(app),
    version: APP_VERSION,
    mailConfigured: app.ctx.mailer.isConfigured(),
    // Ohne E-Mail lässt sich die Registrierung nicht bestätigen
    registrationOpen:
      licenseSettings(app.ctx.settings).registrationOpen && app.ctx.mailer.isConfigured(),
    trialDays: licenseSettings(app.ctx.settings).trialDays,
  }));
}
