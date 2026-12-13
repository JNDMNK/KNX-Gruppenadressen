import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  idSchema,
  KNXPROJ_REPORT_HEADER,
  knxprojFileName,
  MAX_KNXPROJ_UPLOAD_BYTES,
  planSchema,
} from '@ga-planer/shared';
import { badRequest } from '../lib/errors.js';
import { APP_VERSION } from '../lib/version.js';
import { parse } from '../lib/validate.js';
import { currentUser, requireAuth } from '../plugins/auth.js';
import { KnxprodError } from '../services/knxprod.js';
import { buildKnxproj, KnxprojError, unpackUpload } from '../services/knxproj.js';
import { loadProject } from '../services/projects.js';

const idParams = z.object({ id: idSchema });

/** Experimenteller Export als ETS-Projektdatei (.knxproj) */
export default async function projectKnxprojRoutes(app: FastifyInstance) {
  const { db, audit } = app.ctx;
  app.addHook('preHandler', requireAuth);

  // Produktdateien der Aktoren kommen als ZIP-Datei (vom Browser gepackt)
  app.addContentTypeParser(
    ['application/zip', 'application/octet-stream'],
    { parseAs: 'buffer', bodyLimit: MAX_KNXPROJ_UPLOAD_BYTES },
    (_req, body, done) => done(null, body),
  );

  app.post(
    '/api/projects/:id/export/knxproj',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const user = currentUser(req);
      const { id } = parse(idParams, req.params);
      const { row } = loadProject(db, user, id);
      const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      let out;
      try {
        const files = unpackUpload(new Uint8Array(body.buffer, body.byteOffset, body.length));
        out = buildKnxproj({
          plan: planSchema.parse(row.project.plan),
          projectName: row.project.name,
          files,
          toolVersion: APP_VERSION,
        });
      } catch (e) {
        if (e instanceof KnxprojError || e instanceof KnxprodError) throw badRequest(e.code);
        throw e;
      }
      const { report } = out;
      audit.log({
        action: 'project.exported_knxproj',
        actorUserId: user.id,
        actorEmail: user.email,
        companyId: user.companyId,
        targetType: 'project',
        targetId: id,
        ip: req.ip,
        details: {
          addresses: report.addresses,
          devices: report.devices,
          links: report.links,
          warnings: report.warnings.length,
        },
      });
      // Bericht im Header (gekürzt, damit der Header klein bleibt)
      const header = encodeURIComponent(
        JSON.stringify({ ...report, warnings: report.warnings.slice(0, 60) }),
      );
      return reply
        .header('Content-Type', 'application/octet-stream')
        .header(
          'Content-Disposition',
          `attachment; filename="${knxprojFileName(row.project.name)}"`,
        )
        .header('Cache-Control', 'no-store')
        .header(KNXPROJ_REPORT_HEADER, header)
        .header('Access-Control-Expose-Headers', KNXPROJ_REPORT_HEADER)
        .send(Buffer.from(out.zip.buffer, out.zip.byteOffset, out.zip.byteLength));
    },
  );
}
