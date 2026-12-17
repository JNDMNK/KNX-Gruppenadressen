import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { setupSchema } from '@ga-planer/shared';
import { users } from '../db/schema.js';
import { conflict } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { startSession } from './auth.js';
import { createPersonalCompany } from '../services/license.js';

/** Setup-Assistent: legt beim ersten Start das Server-Admin-Konto an. */
export default async function setupRoutes(app: FastifyInstance) {
  app.post(
    '/api/setup',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const input = parse(setupSchema, req.body);
      const passwordHash = await app.ctx.hasher.hash(input.password);
      const id = randomUUID();

      // Prüfung und Anlage in einer Transaktion, damit kein zweites Admin-Konto entstehen kann
      const created = app.ctx.db.transaction((tx) => {
        const existing = tx.select({ id: users.id }).from(users).limit(1).get();
        if (existing) return false;
        tx.insert(users)
          .values({ id, email: input.email, name: input.name, passwordHash, role: 'superadmin' })
          .run();
        createPersonalCompany(tx, { id, name: input.name }, 'solo', 0);
        return true;
      });
      if (!created) throw conflict('setup_already_done');
      app.ctx.settings.set('personalCompaniesDone', true);

      app.ctx.audit.log({
        action: 'setup.completed',
        actorUserId: id,
        actorEmail: input.email,
        ip: req.ip,
      });
      const user = startSession(app, req, reply, id);
      return reply.code(201).send({ user });
    },
  );
}
