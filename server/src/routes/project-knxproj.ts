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
import {
  EtsProjectError,
  etsProjectInfo,
  mergeIntoEtsProject,
  readEtsProject,
} from '../services/etsproj.js';
import { buildKnxproj, KnxprojError, unpackUpload } from '../services/knxproj.js';
import { loadProject } from '../services/projects.js';

const idParams = z.object({ id: idSchema });
const mergeQuery = z.object({ keepSignature: z.enum(['0', '1']).default('0') });

const bytesOf = (body: unknown): Uint8Array => {
  const b = Buffer.isBuffer(body) ? body : Buffer.alloc(0);
  return new Uint8Array(b.buffer, b.byteOffset, b.length);
};

function readEts(body: unknown) {
  const data = bytesOf(body);
  if (!data.length) throw badRequest('ets_invalid');
  try {
    return readEtsProject(data);
  } catch (e) {
    if (e instanceof EtsProjectError) throw badRequest(e.code);
    throw e;
  }
}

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
      let out;
      try {
        const files = unpackUpload(bytesOf(req.body));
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

  /** ETS-Projekt lesen: Geräte mit ihren sichtbaren Objekten zur Übernahme (speichert nichts) */
  app.post(
    '/api/projects/:id/import/ets',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req) => {
      const user = currentUser(req);
      const { id } = parse(idParams, req.params);
      loadProject(db, user, id);
      return etsProjectInfo(readEts(req.body));
    },
  );

  /** Verknüpfungen der Planung in das mitgeschickte ETS-Projekt schreiben (experimentell) */
  app.post(
    '/api/projects/:id/export/ets-merge',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const user = currentUser(req);
      const { id } = parse(idParams, req.params);
      const q = parse(mergeQuery, req.query);
      const { row } = loadProject(db, user, id);
      const ets = readEts(req.body);
      const out = mergeIntoEtsProject(ets, planSchema.parse(row.project.plan), {
        keepSignature: q.keepSignature === '1',
      });
      const { report } = out;
      audit.log({
        action: 'project.exported_ets_merge',
        actorUserId: user.id,
        actorEmail: user.email,
        companyId: user.companyId,
        targetType: 'project',
        targetId: id,
        ip: req.ip,
        details: { devices: report.devices, links: report.links, addresses: report.addresses },
      });
      const header = encodeURIComponent(
        JSON.stringify({ ...report, warnings: report.warnings.slice(0, 60) }),
      );
      const base = ets.projectName || row.project.name;
      return reply
        .header('Content-Type', 'application/octet-stream')
        .header(
          'Content-Disposition',
          `attachment; filename="${knxprojFileName(`${base} GA-Planer`)}"`,
        )
        .header('Cache-Control', 'no-store')
        .header(KNXPROJ_REPORT_HEADER, header)
        .send(Buffer.from(out.zip.buffer, out.zip.byteOffset, out.zip.byteLength));
    },
  );
}
