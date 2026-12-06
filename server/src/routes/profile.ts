import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { changePasswordSchema, updateProfileSchema } from '@ga-planer/shared';
import { users } from '../db/schema.js';
import { badRequest } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { currentUser, requireAuth } from '../plugins/auth.js';

export default async function profileRoutes(app: FastifyInstance) {
  const { db, hasher, audit } = app.ctx;

  app.patch('/api/profile', { preHandler: requireAuth }, async (req) => {
    const me = currentUser(req);
    const input = parse(updateProfileSchema, req.body);
    db.update(users)
      .set({ name: input.name, updatedAt: Date.now() })
      .where(eq(users.id, me.id))
      .run();
    audit.log({ action: 'profile.updated', actorUserId: me.id, actorEmail: me.email, ip: req.ip });
    return { user: { ...me, name: input.name } };
  });

  app.post(
    '/api/profile/password',
    { preHandler: requireAuth, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req) => {
      const me = currentUser(req);
      const input = parse(changePasswordSchema, req.body);
      const record = req.userRecord!;
      if (
        !record.passwordHash ||
        !(await hasher.verify(record.passwordHash, input.currentPassword))
      ) {
        throw badRequest('wrong_current_password');
      }
      const hash = await hasher.hash(input.newPassword);
      db.update(users)
        .set({ passwordHash: hash, updatedAt: Date.now() })
        .where(eq(users.id, me.id))
        .run();
      // Andere Sitzungen abmelden
      app.ctx.sessions.destroyAllForUser(me.id, req.sessionId ?? undefined);
      audit.log({
        action: 'auth.password_changed',
        actorUserId: me.id,
        actorEmail: me.email,
        ip: req.ip,
      });
      return { ok: true };
    },
  );
}
