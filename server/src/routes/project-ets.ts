import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { idSchema, MAX_KNXPROJ_UPLOAD_BYTES } from '@ga-planer/shared';
import { badRequest } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { currentUser, requireAuth } from '../plugins/auth.js';
import { EtsProjectError, readEtsProject } from '../services/etsproj.js';
import { loadProjectMeta } from '../services/projects.js';

const idParams = z.object({ id: idSchema });

/** Import eines ETS-Projekts (.knxproj): liefert Gruppenadressen, Geräte und Verknüpfungen */
export default async function projectEtsRoutes(app: FastifyInstance) {
  const { db } = app.ctx;
  app.addHook('preHandler', requireAuth);

  app.addContentTypeParser(
    ['application/zip', 'application/octet-stream'],
    { parseAs: 'buffer', bodyLimit: MAX_KNXPROJ_UPLOAD_BYTES },
    (_req, body, done) => done(null, body),
  );

  // Die Datei wird nur gelesen und nicht gespeichert; übernommen wird im Browser.
  app.post(
    '/api/projects/:id/import/ets',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req) => {
      const user = currentUser(req);
      const { id } = parse(idParams, req.params);
      loadProjectMeta(db, user, id);
      const b = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (!b.length) throw badRequest('ets_invalid');
      try {
        return readEtsProject(new Uint8Array(b.buffer, b.byteOffset, b.length));
      } catch (e) {
        if (e instanceof EtsProjectError) throw badRequest(e.code);
        throw e;
      }
    },
  );
}
