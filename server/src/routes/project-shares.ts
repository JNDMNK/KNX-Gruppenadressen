import type { FastifyInstance } from 'fastify';
import { and, count, desc, eq, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  createShareSchema,
  idSchema,
  MAX_COMMENTS_PER_SHARE,
  MAX_SHARES_PER_PROJECT,
  planSchema,
  resolveCommentSchema,
  shareCommentSchema,
  updateShareSchema,
  type Plan,
  type ProjectShareView,
  type PublicShareComment,
  type PublicShareView,
  type SessionUser,
  type ShareCommentView,
} from '@ga-planer/shared';
import {
  projects,
  projectShares,
  projectVersions,
  shareComments,
  users,
  type ProjectShare,
} from '../db/schema.js';
import { randomToken } from '../lib/crypto.js';
import { badRequest, notFound } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { currentUser, requireAuth } from '../plugins/auth.js';
import { loadProjectMeta } from '../services/projects.js';

const DAY = 24 * 60 * 60 * 1000;
const idParams = z.object({ id: idSchema });
const shareParams = z.object({ id: idSchema, sid: idSchema });
const commentParams = z.object({ id: idSchema, cid: idSchema });
const tokenParams = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{20,100}$/) });

/** Kunden-Links verwalten (angemeldet) und öffentlich ansehen/kommentieren */
export default async function projectShareRoutes(app: FastifyInstance) {
  const { db, audit } = app.ctx;

  const log = (
    user: SessionUser,
    action: string,
    projectId: string,
    ip: string,
    details: Record<string, unknown>,
  ) =>
    audit.log({
      action,
      actorUserId: user.id,
      actorEmail: user.email,
      companyId: user.companyId,
      targetType: 'project',
      targetId: projectId,
      ip,
      details,
    });

  function list(projectId: string): ProjectShareView[] {
    const counts = new Map(
      db
        .select({
          shareId: shareComments.shareId,
          total: count(),
          open: sql<number>`sum(case when ${shareComments.resolvedAt} is null then 1 else 0 end)`,
        })
        .from(shareComments)
        .where(eq(shareComments.projectId, projectId))
        .groupBy(shareComments.shareId)
        .all()
        .map((r) => [r.shareId, r]),
    );
    return db
      .select({ s: projectShares, versionName: projectVersions.name, createdByName: users.name })
      .from(projectShares)
      .leftJoin(projectVersions, eq(projectVersions.id, projectShares.versionId))
      .leftJoin(users, eq(users.id, projectShares.createdByUserId))
      .where(eq(projectShares.projectId, projectId))
      .orderBy(desc(projectShares.createdAt))
      .all()
      .map((r) => ({
        id: r.s.id,
        token: r.s.token,
        label: r.s.label,
        versionId: r.s.versionId,
        versionName: r.versionName,
        allowComments: r.s.allowComments,
        createdAt: r.s.createdAt,
        createdByName: r.createdByName,
        expiresAt: r.s.expiresAt,
        lastViewedAt: r.s.lastViewedAt,
        viewCount: r.s.viewCount,
        commentCount: counts.get(r.s.id)?.total ?? 0,
        openComments: Number(counts.get(r.s.id)?.open ?? 0),
      }));
  }

  function loadShare(projectId: string, sid: string): ProjectShare {
    const s = db
      .select()
      .from(projectShares)
      .where(and(eq(projectShares.id, sid), eq(projectShares.projectId, projectId)))
      .get();
    if (!s) throw notFound();
    return s;
  }

  const resolver = alias(users, 'resolver');
  function comments(projectId: string): ShareCommentView[] {
    return db
      .select({ c: shareComments, label: projectShares.label, resolvedByName: resolver.name })
      .from(shareComments)
      .innerJoin(projectShares, eq(projectShares.id, shareComments.shareId))
      .leftJoin(resolver, eq(resolver.id, shareComments.resolvedByUserId))
      .where(eq(shareComments.projectId, projectId))
      .orderBy(desc(shareComments.createdAt))
      .all()
      .map((r) => ({
        id: r.c.id,
        shareId: r.c.shareId,
        shareLabel: r.label,
        roomId: r.c.roomId,
        roomName: r.c.roomName,
        authorName: r.c.authorName,
        text: r.c.text,
        createdAt: r.c.createdAt,
        resolvedAt: r.c.resolvedAt,
        resolvedByName: r.resolvedByName,
      }));
  }

  // ---------- Verwaltung (angemeldet) ----------
  await app.register(async (auth) => {
    auth.addHook('preHandler', requireAuth);

    auth.get('/api/projects/:id/shares', async (req) => {
      const { id } = parse(idParams, req.params);
      loadProjectMeta(db, currentUser(req), id, 'write');
      return list(id);
    });

    auth.post('/api/projects/:id/shares', async (req, reply) => {
      const user = currentUser(req);
      const { id } = parse(idParams, req.params);
      loadProjectMeta(db, user, id, 'write');
      const input = parse(createShareSchema, req.body);
      const n = db
        .select({ n: count() })
        .from(projectShares)
        .where(eq(projectShares.projectId, id))
        .get()!.n;
      if (n >= MAX_SHARES_PER_PROJECT) {
        throw badRequest('share_limit', { max: MAX_SHARES_PER_PROJECT });
      }
      if (input.versionId) {
        const v = db
          .select({ id: projectVersions.id })
          .from(projectVersions)
          .where(and(eq(projectVersions.id, input.versionId), eq(projectVersions.projectId, id)))
          .get();
        if (!v) throw notFound('version_not_found');
      }
      const shareId = randomUUID();
      db.insert(projectShares)
        .values({
          id: shareId,
          projectId: id,
          token: randomToken(24),
          label: input.label,
          versionId: input.versionId,
          allowComments: input.allowComments,
          createdByUserId: user.id,
          expiresAt: input.expiresInDays ? Date.now() + input.expiresInDays * DAY : null,
        })
        .run();
      log(user, 'project.share_created', id, req.ip, {
        label: input.label,
        version: input.versionId,
      });
      return reply.code(201).send(list(id).find((s) => s.id === shareId));
    });

    auth.patch('/api/projects/:id/shares/:sid', async (req) => {
      const user = currentUser(req);
      const { id, sid } = parse(shareParams, req.params);
      loadProjectMeta(db, user, id, 'write');
      const input = parse(updateShareSchema, req.body);
      const s = loadShare(id, sid);
      db.update(projectShares)
        .set({
          label: input.label ?? s.label,
          allowComments: input.allowComments ?? s.allowComments,
        })
        .where(eq(projectShares.id, sid))
        .run();
      return list(id);
    });

    auth.delete('/api/projects/:id/shares/:sid', async (req) => {
      const user = currentUser(req);
      const { id, sid } = parse(shareParams, req.params);
      loadProjectMeta(db, user, id, 'write');
      const s = loadShare(id, sid);
      db.delete(projectShares).where(eq(projectShares.id, sid)).run();
      log(user, 'project.share_revoked', id, req.ip, { label: s.label });
      return list(id);
    });

    auth.get('/api/projects/:id/share-comments', async (req) => {
      const { id } = parse(idParams, req.params);
      loadProjectMeta(db, currentUser(req), id);
      return comments(id);
    });

    auth.patch('/api/projects/:id/share-comments/:cid', async (req) => {
      const user = currentUser(req);
      const { id, cid } = parse(commentParams, req.params);
      loadProjectMeta(db, user, id, 'write');
      const { resolved } = parse(resolveCommentSchema, req.body);
      const res = db
        .update(shareComments)
        .set(
          resolved
            ? { resolvedAt: Date.now(), resolvedByUserId: user.id }
            : { resolvedAt: null, resolvedByUserId: null },
        )
        .where(and(eq(shareComments.id, cid), eq(shareComments.projectId, id)))
        .run();
      if (res.changes !== 1) throw notFound();
      return comments(id);
    });

    auth.delete('/api/projects/:id/share-comments/:cid', async (req) => {
      const user = currentUser(req);
      const { id, cid } = parse(commentParams, req.params);
      loadProjectMeta(db, user, id, 'write');
      const res = db
        .delete(shareComments)
        .where(and(eq(shareComments.id, cid), eq(shareComments.projectId, id)))
        .run();
      if (res.changes !== 1) throw notFound();
      return comments(id);
    });
  });

  // ---------- Öffentlich (ohne Anmeldung) ----------
  const strict = { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };
  const commentLimit = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

  function openShare(token: string) {
    const r = db
      .select({
        s: projectShares,
        name: projects.name,
        customer: projects.customer,
        plan: projects.plan,
        updatedAt: projects.updatedAt,
        versionName: projectVersions.name,
        versionPlan: projectVersions.plan,
        versionAt: projectVersions.createdAt,
      })
      .from(projectShares)
      .innerJoin(projects, eq(projects.id, projectShares.projectId))
      .leftJoin(projectVersions, eq(projectVersions.id, projectShares.versionId))
      .where(eq(projectShares.token, token))
      .get();
    if (!r || (r.s.expiresAt !== null && r.s.expiresAt <= Date.now())) {
      throw notFound('share_invalid');
    }
    return r;
  }

  function publicComments(shareId: string): PublicShareComment[] {
    return db
      .select()
      .from(shareComments)
      .where(eq(shareComments.shareId, shareId))
      .orderBy(shareComments.createdAt)
      .all()
      .map((c) => ({
        id: c.id,
        roomId: c.roomId,
        roomName: c.roomName,
        authorName: c.authorName,
        text: c.text,
        createdAt: c.createdAt,
        resolved: c.resolvedAt !== null,
      }));
  }

  /** Nur der Plan geht hinaus, nicht die internen Projektnotizen */
  function publicPlan(raw: unknown): Plan {
    // Offene Punkte und Aktoren (mit Preisen) sind intern und gehen nicht an Kunden
    return { ...planSchema.parse(raw), tasks: [], devices: [] };
  }

  app.get('/api/share/:token', strict, async (req, reply): Promise<PublicShareView> => {
    const { token } = parse(tokenParams, req.params);
    const r = openShare(token);
    db.update(projectShares)
      .set({ lastViewedAt: Date.now(), viewCount: sql`${projectShares.viewCount} + 1` })
      .where(eq(projectShares.id, r.s.id))
      .run();
    reply.header('cache-control', 'no-store');
    reply.header('x-robots-tag', 'noindex, nofollow');
    return {
      projectName: r.name,
      customer: r.customer,
      label: r.s.label,
      versionName: r.versionName,
      updatedAt: r.s.versionId ? (r.versionAt ?? r.updatedAt) : r.updatedAt,
      plan: publicPlan(r.s.versionId ? r.versionPlan : r.plan),
      allowComments: r.s.allowComments,
      comments: publicComments(r.s.id),
    };
  });

  app.post('/api/share/:token/comments', commentLimit, async (req, reply) => {
    const { token } = parse(tokenParams, req.params);
    const r = openShare(token);
    if (!r.s.allowComments) throw badRequest('share_comments_disabled');
    const input = parse(shareCommentSchema, req.body);
    const n = db
      .select({ n: count() })
      .from(shareComments)
      .where(eq(shareComments.shareId, r.s.id))
      .get()!.n;
    if (n >= MAX_COMMENTS_PER_SHARE) {
      throw badRequest('comment_limit', { max: MAX_COMMENTS_PER_SHARE });
    }
    let roomName = '';
    if (input.roomId) {
      const plan = publicPlan(r.s.versionId ? r.versionPlan : r.plan);
      const room = plan.rooms.find((x) => x.id === input.roomId);
      if (!room) throw badRequest('room_not_found');
      roomName = room.name;
    }
    db.insert(shareComments)
      .values({
        id: randomUUID(),
        shareId: r.s.id,
        projectId: r.s.projectId,
        roomId: input.roomId,
        roomName,
        authorName: input.authorName,
        text: input.text,
      })
      .run();
    return reply.code(201).send(publicComments(r.s.id));
  });
}
