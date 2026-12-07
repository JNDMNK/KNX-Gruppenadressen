import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  buildFunctionExport,
  buildGuidelineExport,
  copyFunctionSchema,
  copyGuidelineSchema,
  createGuidelineSchema,
  exampleGuideline,
  exampleGuidelineSchema,
  exportFileName,
  functionTemplateDataSchema,
  renameInRoomTemplates,
  saveRoomTemplatesSchema,
  idSchema,
  importRequestSchema,
  reorderSchema,
  templateExportSchema,
  updateGuidelineSchema,
  type ImportConflict,
  type ImportPreview,
  type ImportResult,
  type SessionUser,
  type TemplateExport,
  type TemplatesOverview,
} from '@ga-planer/shared';
import type { AppContext } from '../context.js';
import { functionTemplates, guidelines } from '../db/schema.js';
import { AppError, badRequest } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { APP_VERSION } from '../lib/version.js';
import { currentUser, requireAuth } from '../plugins/auth.js';
import {
  companyOnlyTemplates,
  ensureMainGroups,
  exportData,
  findFunctionByName,
  findGuidelineByName,
  functionNames,
  guidelineNames,
  insertFunction,
  insertGuideline,
  listVisibleGuidelines,
  loadFunctionForRead,
  loadFunctionForWrite,
  loadGuidelineForRead,
  loadGuidelineForWrite,
  ownerForScope,
  reorderFunctions,
  replaceGuidelineContent,
  rowToFunctionData,
  rowToFunctionView,
  toDetail,
  touchGuideline,
  uniqueName,
  updateFunction,
} from '../services/templates.js';

const idParams = z.object({ id: idSchema });

/** Validiert eine Import-Datei; Fehler werden mit Pfad zurückgegeben. */
function parseImport(data: unknown): TemplateExport {
  const format =
    data && typeof data === 'object' && !Array.isArray(data)
      ? (data as { format?: unknown }).format
      : undefined;
  if (format !== 'ga-planer/guideline' && format !== 'ga-planer/function-template') {
    throw new AppError(400, 'import_unknown_format', 'Keine GA-Planer-Vorlagendatei');
  }
  const r = templateExportSchema.safeParse(data);
  if (!r.success) {
    const issues = r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    const versionIssue = issues.find((i) => i.message === 'schema_version_unsupported');
    throw new AppError(
      400,
      versionIssue ? 'schema_version_unsupported' : 'import_invalid',
      'Ungültige Importdatei',
      issues.slice(0, 50),
    );
  }
  return r.data;
}

export default async function templateRoutes(app: FastifyInstance) {
  const ctx: AppContext = app.ctx;
  const { db, audit } = ctx;
  app.addHook('preHandler', requireAuth);

  const log = (
    user: SessionUser,
    action: string,
    targetId: string,
    ip: string,
    details?: Record<string, unknown>,
  ) =>
    audit.log({
      action,
      actorUserId: user.id,
      actorEmail: user.email,
      companyId: user.companyId,
      targetType: 'guideline',
      targetId,
      ip,
      details: details ?? null,
    });

  // ---------- Übersicht ----------
  app.get('/api/templates', async (req): Promise<TemplatesOverview> => {
    const user = currentUser(req);
    return {
      guidelines: listVisibleGuidelines(db, user),
      onlyCompanyTemplates: companyOnlyTemplates(db, user),
      canEditCompany: Boolean(user.companyId && user.companyRole === 'admin'),
    };
  });

  // ---------- Richtlinien ----------
  app.post('/api/templates/guidelines', async (req, reply) => {
    const user = currentUser(req);
    const input = parse(createGuidelineSchema, req.body);
    const owner = ownerForScope(user, input.scope);
    const id = db.transaction((tx) =>
      insertGuideline(
        tx,
        owner,
        { ...input, name: uniqueName(input.name, guidelineNames(tx, owner)), functions: [] },
        user.id,
      ),
    );
    log(user, 'template.guideline_created', id, req.ip, { scope: input.scope });
    return reply.code(201).send(toDetail(db, user, loadGuidelineForRead(db, user, id)));
  });

  app.post('/api/templates/example', async (req, reply) => {
    const user = currentUser(req);
    const { scope } = parse(exampleGuidelineSchema, req.body);
    const owner = ownerForScope(user, scope);
    const data = exampleGuideline();
    const id = db.transaction((tx) =>
      insertGuideline(
        tx,
        owner,
        { ...data, name: uniqueName(data.name, guidelineNames(tx, owner)) },
        user.id,
      ),
    );
    log(user, 'template.guideline_created', id, req.ip, { scope, example: true });
    return reply.code(201).send(toDetail(db, user, loadGuidelineForRead(db, user, id)));
  });

  app.get('/api/templates/guidelines/:id', async (req) => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    return toDetail(db, user, loadGuidelineForRead(db, user, id));
  });

  app.patch('/api/templates/guidelines/:id', async (req) => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    const input = parse(updateGuidelineSchema, req.body);
    const g = loadGuidelineForWrite(db, user, id);
    if (input.mainGroups) {
      // Hauptgruppen, die noch von Funktionen verwendet werden, dürfen nicht verschwinden.
      const used = db
        .select({ mg: functionTemplates.mainGroup })
        .from(functionTemplates)
        .where(eq(functionTemplates.guidelineId, id))
        .all();
      input.mainGroups = ensureMainGroups(
        input.mainGroups,
        used.map((u) => ({ mainGroup: u.mg })),
      );
    }
    db.update(guidelines)
      .set({ ...input, updatedAt: Date.now() })
      .where(eq(guidelines.id, g.id))
      .run();
    log(user, 'template.guideline_updated', id, req.ip);
    return toDetail(db, user, loadGuidelineForRead(db, user, id));
  });

  app.delete('/api/templates/guidelines/:id', async (req) => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    const g = loadGuidelineForWrite(db, user, id);
    db.delete(guidelines).where(eq(guidelines.id, g.id)).run();
    log(user, 'template.guideline_deleted', id, req.ip, { name: g.name });
    return { ok: true };
  });

  app.post('/api/templates/guidelines/:id/copy', async (req, reply) => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    const input = parse(copyGuidelineSchema, req.body);
    const source = loadGuidelineForRead(db, user, id);
    const owner = ownerForScope(user, input.scope);
    const data = exportData(db, source);
    const newId = db.transaction((tx) => {
      const taken = guidelineNames(tx, owner);
      const name = input.name
        ? uniqueName(input.name, taken)
        : uniqueName(source.name, taken, true);
      return insertGuideline(tx, owner, { ...data, name }, user.id);
    });
    log(user, 'template.guideline_copied', newId, req.ip, { from: id, scope: input.scope });
    return reply.code(201).send(toDetail(db, user, loadGuidelineForRead(db, user, newId)));
  });

  app.get('/api/templates/guidelines/:id/export', async (req, reply) => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    const g = loadGuidelineForRead(db, user, id);
    reply.header(
      'Content-Disposition',
      `attachment; filename="${exportFileName(g.name, 'richtlinie')}"`,
    );
    return buildGuidelineExport(exportData(db, g), APP_VERSION);
  });

  app.post('/api/templates/guidelines/:id/reorder', async (req) => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    const { ids } = parse(reorderSchema, req.body);
    const g = loadGuidelineForWrite(db, user, id);
    const ok = db.transaction((tx) => reorderFunctions(tx, g, ids));
    if (!ok) throw badRequest('reorder_mismatch');
    return toDetail(db, user, loadGuidelineForRead(db, user, id));
  });

  /** Raumvorlagen der Richtlinie ersetzen */
  app.put('/api/templates/guidelines/:id/room-templates', async (req) => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    const { roomTemplates } = parse(saveRoomTemplatesSchema, req.body);
    const g = loadGuidelineForWrite(db, user, id);
    const names = new Set(functionNames(db, g.id).map((n) => n.toLowerCase()));
    const unknown = roomTemplates
      .flatMap((r) => r.items.map((i) => i.function))
      .find((n) => !names.has(n.toLowerCase()));
    if (unknown) throw badRequest('room_template_unknown_function', { name: unknown });
    db.update(guidelines)
      .set({ roomTemplates, updatedAt: Date.now() })
      .where(eq(guidelines.id, g.id))
      .run();
    log(user, 'template.room_templates_updated', id, req.ip, { count: roomTemplates.length });
    return toDetail(db, user, loadGuidelineForRead(db, user, id));
  });

  // ---------- Funktionsvorlagen ----------
  app.post('/api/templates/guidelines/:id/functions', async (req, reply) => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    const data = parse(functionTemplateDataSchema, req.body);
    const g = loadGuidelineForWrite(db, user, id);
    const fnId = db.transaction((tx) => {
      if (findFunctionByName(tx, g.id, data.name)) throw new AppError(409, 'function_name_exists');
      return insertFunction(tx, g, data);
    });
    log(user, 'template.function_created', g.id, req.ip, { functionId: fnId, name: data.name });
    const row = db.select().from(functionTemplates).where(eq(functionTemplates.id, fnId)).get()!;
    return reply.code(201).send(rowToFunctionView(row));
  });

  app.get('/api/templates/functions/:id', async (req) => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    return rowToFunctionView(loadFunctionForRead(db, user, id).fn);
  });

  app.put('/api/templates/functions/:id', async (req) => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    const data = parse(functionTemplateDataSchema, req.body);
    const { fn, guideline } = loadFunctionForWrite(db, user, id);
    db.transaction((tx) => {
      const clash = findFunctionByName(tx, guideline.id, data.name);
      if (clash && clash.id !== fn.id) throw new AppError(409, 'function_name_exists');
      updateFunction(tx, guideline, fn.id, data);
      if (data.name !== fn.name) {
        // Raumvorlagen verweisen über den Namen auf die Funktion
        const g = tx.select().from(guidelines).where(eq(guidelines.id, guideline.id)).get()!;
        tx.update(guidelines)
          .set({ roomTemplates: renameInRoomTemplates(g.roomTemplates, fn.name, data.name) })
          .where(eq(guidelines.id, guideline.id))
          .run();
      }
    });
    log(user, 'template.function_updated', guideline.id, req.ip, { functionId: fn.id });
    return rowToFunctionView(
      db.select().from(functionTemplates).where(eq(functionTemplates.id, id)).get()!,
    );
  });

  app.delete('/api/templates/functions/:id', async (req) => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    const { fn, guideline } = loadFunctionForWrite(db, user, id);
    db.transaction((tx) => {
      tx.delete(functionTemplates).where(eq(functionTemplates.id, fn.id)).run();
      touchGuideline(tx, guideline);
    });
    log(user, 'template.function_deleted', guideline.id, req.ip, {
      functionId: fn.id,
      name: fn.name,
    });
    return { ok: true };
  });

  /** Dupliziert eine Funktionsvorlage in dieselbe oder eine andere (bearbeitbare) Richtlinie. */
  app.post('/api/templates/functions/:id/copy', async (req, reply) => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    const input = parse(copyFunctionSchema, req.body);
    const { fn, guideline } = loadFunctionForRead(db, user, id);
    const target = loadGuidelineForWrite(db, user, input.targetGuidelineId ?? guideline.id);
    const data = rowToFunctionData(fn);
    const newId = db.transaction((tx) => {
      const name = uniqueName(data.name, functionNames(tx, target.id), target.id === guideline.id);
      return insertFunction(tx, target, { ...data, name });
    });
    log(user, 'template.function_copied', target.id, req.ip, { from: fn.id, functionId: newId });
    return reply
      .code(201)
      .send(
        rowToFunctionView(
          db.select().from(functionTemplates).where(eq(functionTemplates.id, newId)).get()!,
        ),
      );
  });

  app.get('/api/templates/functions/:id/export', async (req, reply) => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    const { fn } = loadFunctionForRead(db, user, id);
    reply.header(
      'Content-Disposition',
      `attachment; filename="${exportFileName(fn.name, 'funktion')}"`,
    );
    return buildFunctionExport(rowToFunctionData(fn), APP_VERSION);
  });

  // ---------- Import ----------
  function resolveTarget(
    user: SessionUser,
    parsed: TemplateExport,
    scope: 'personal' | 'company',
    targetGuidelineId?: string,
  ) {
    if (parsed.format === 'ga-planer/guideline')
      return { owner: ownerForScope(user, scope), guideline: null };
    if (!targetGuidelineId) throw badRequest('import_target_required');
    return { owner: null, guideline: loadGuidelineForWrite(db, user, targetGuidelineId) };
  }

  app.post('/api/templates/import/preview', async (req): Promise<ImportPreview> => {
    const user = currentUser(req);
    const input = parse(importRequestSchema, req.body);
    const parsed = parseImport(input.data);
    const { owner, guideline } = resolveTarget(user, parsed, input.scope, input.targetGuidelineId);
    const conflicts: ImportConflict[] = [];
    const meta = {
      schemaVersion: parsed.schemaVersion,
      appVersion: parsed.appVersion ?? null,
      exportedAt: parsed.exportedAt ?? null,
    };
    if (parsed.format === 'ga-planer/guideline') {
      const existing = findGuidelineByName(db, owner!, parsed.guideline.name);
      if (existing)
        conflicts.push({ type: 'guideline', name: existing.name, existingId: existing.id });
      const fns = parsed.guideline.functions;
      return {
        kind: 'guideline',
        name: parsed.guideline.name,
        ...meta,
        functionCount: fns.length,
        objectCount: fns.reduce((n, f) => n + f.objects.length, 0),
        functions: fns.map((f) => ({
          name: f.name,
          objects: f.objects.length,
          mainGroup: f.mainGroup,
        })),
        conflicts,
      };
    }
    const f = parsed.functionTemplate;
    const existing = findFunctionByName(db, guideline!.id, f.name);
    if (existing)
      conflicts.push({ type: 'function', name: existing.name, existingId: existing.id });
    return {
      kind: 'function',
      name: f.name,
      ...meta,
      functionCount: 1,
      objectCount: f.objects.length,
      functions: [{ name: f.name, objects: f.objects.length, mainGroup: f.mainGroup }],
      conflicts,
    };
  });

  app.post('/api/templates/import', async (req, reply): Promise<ImportResult> => {
    const user = currentUser(req);
    const input = parse(importRequestSchema, req.body);
    const parsed = parseImport(input.data);
    const { owner, guideline } = resolveTarget(user, parsed, input.scope, input.targetGuidelineId);

    let result: ImportResult;
    if (parsed.format === 'ga-planer/guideline') {
      const data = parsed.guideline;
      result = db.transaction((tx): ImportResult => {
        const existing = findGuidelineByName(tx, owner!, data.name);
        if (existing && input.conflict === 'skip')
          return {
            status: 'skipped',
            kind: 'guideline',
            guidelineId: existing.id,
            name: existing.name,
          };
        if (existing && input.conflict === 'overwrite') {
          replaceGuidelineContent(tx, existing, data);
          return {
            status: 'overwritten',
            kind: 'guideline',
            guidelineId: existing.id,
            name: existing.name,
          };
        }
        const name = uniqueName(data.name, guidelineNames(tx, owner!));
        return {
          status: 'created',
          kind: 'guideline',
          guidelineId: insertGuideline(tx, owner!, { ...data, name }, user.id),
          name,
        };
      });
    } else {
      const data = parsed.functionTemplate;
      const g = guideline!;
      result = db.transaction((tx): ImportResult => {
        const existing = findFunctionByName(tx, g.id, data.name);
        if (existing && input.conflict === 'skip')
          return {
            status: 'skipped',
            kind: 'function',
            guidelineId: g.id,
            functionId: existing.id,
            name: existing.name,
          };
        if (existing && input.conflict === 'overwrite') {
          updateFunction(tx, g, existing.id, { ...data, name: existing.name });
          return {
            status: 'overwritten',
            kind: 'function',
            guidelineId: g.id,
            functionId: existing.id,
            name: existing.name,
          };
        }
        const name = uniqueName(data.name, functionNames(tx, g.id));
        return {
          status: 'created',
          kind: 'function',
          guidelineId: g.id,
          functionId: insertFunction(tx, g, { ...data, name }),
          name,
        };
      });
    }
    log(user, 'template.imported', result.guidelineId, req.ip, {
      kind: result.kind,
      status: result.status,
      name: result.name,
    });
    return reply.code(result.status === 'created' ? 201 : 200).send(result);
  });
}
