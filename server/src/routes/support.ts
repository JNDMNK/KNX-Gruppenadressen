import type { FastifyInstance, FastifyReply } from 'fastify';
import { and, asc, count, desc, eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  idSchema,
  pushSubscribeSchema,
  sniffImageType,
  SUPPORT_IMAGE_MAX_BYTES,
  SUPPORT_STATUS,
  supportReplySchema,
  supportStatusSchema,
  supportTicketCreateSchema,
  type SupportCategory,
  type SupportImageInput,
  type SupportTicketDetail,
  type SupportTicketSummary,
} from '@ga-planer/shared';
import {
  companies,
  pushSubscriptions,
  supportMessages,
  supportTickets,
  users,
  type SupportTicketRow,
} from '../db/schema.js';
import { badRequest, notFound } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { currentUser, requireAuth, requireSuperadmin } from '../plugins/auth.js';
import { alertAdmins } from '../services/license.js';
import { supportReplyMail } from '../services/mail-templates.js';
import { pushToUsers, vapidKeys } from '../services/push.js';

const idParams = z.object({ id: idSchema });
const messageParams = z.object({ id: idSchema, messageId: idSchema });
const listQuery = z.object({ status: z.enum(SUPPORT_STATUS).optional() });
const unsubscribeSchema = z.object({ endpoint: z.string().max(1000) });

const CATEGORY_LABEL: Record<SupportCategory, string> = {
  bug: 'Fehler',
  question: 'Frage',
  wish: 'Wunsch',
  license: 'Lizenz',
};

/** base64 → Bild prüfen (Größe und tatsächlicher Dateityp) */
function decodeImage(img: SupportImageInput | null): { data: Buffer; type: string } | null {
  if (!img) return null;
  const data = Buffer.from(img.data, 'base64');
  if (data.length === 0 || data.length > SUPPORT_IMAGE_MAX_BYTES) {
    throw badRequest('support_image_invalid');
  }
  const type = sniffImageType(data);
  if (!type) throw badRequest('support_image_invalid');
  return { data, type };
}

/**
 * Support: Nutzer schreiben dem Server-Admin, der Admin antwortet im Postfach.
 * Dazu Web-Push für Server-Admins (Benachrichtigung über Anfragen).
 */
export default async function supportRoutes(app: FastifyInstance) {
  const ctx = app.ctx;
  const { db, audit } = ctx;
  const logNotifyError = (err: unknown) =>
    app.log.warn({ err }, 'Support-Benachrichtigung fehlgeschlagen');

  function summaries(rows: SupportTicketRow[]): SupportTicketSummary[] {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const counts = new Map(
      db
        .select({ ticketId: supportMessages.ticketId, n: count() })
        .from(supportMessages)
        .where(inArray(supportMessages.ticketId, ids))
        .groupBy(supportMessages.ticketId)
        .all()
        .map((c) => [c.ticketId, c.n]),
    );
    const userIds = [...new Set(rows.map((r) => r.userId).filter((v): v is string => !!v))];
    const companyIds = [...new Set(rows.map((r) => r.companyId).filter((v): v is string => !!v))];
    const userMap = new Map(
      userIds.length
        ? db
            .select({ id: users.id, name: users.name, email: users.email })
            .from(users)
            .where(inArray(users.id, userIds))
            .all()
            .map((u) => [u.id, u])
        : [],
    );
    const companyMap = new Map(
      companyIds.length
        ? db
            .select({ id: companies.id, name: companies.name })
            .from(companies)
            .where(inArray(companies.id, companyIds))
            .all()
            .map((c) => [c.id, c.name])
        : [],
    );
    return rows.map((r) => {
      const u = r.userId ? userMap.get(r.userId) : undefined;
      return {
        id: r.id,
        category: r.category,
        subject: r.subject,
        status: r.status,
        userName: u?.name ?? '–',
        userEmail: u?.email ?? '',
        companyName: (r.companyId && companyMap.get(r.companyId)) || '',
        lastFromAdmin: r.lastFromAdmin,
        unread: r.lastFromAdmin && !r.userSeen,
        messageCount: counts.get(r.id) ?? 0,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      };
    });
  }

  function detail(row: SupportTicketRow): SupportTicketDetail {
    const msgs = db
      .select({
        id: supportMessages.id,
        fromAdmin: supportMessages.fromAdmin,
        body: supportMessages.body,
        imageType: supportMessages.imageType,
        createdAt: supportMessages.createdAt,
        authorName: users.name,
      })
      .from(supportMessages)
      .leftJoin(users, eq(users.id, supportMessages.authorUserId))
      .where(eq(supportMessages.ticketId, row.id))
      .orderBy(asc(supportMessages.createdAt))
      .all();
    const c = row.context;
    return {
      ...summaries([row])[0]!,
      context: {
        version: c.version ?? '',
        path: c.path ?? '',
        userAgent: c.userAgent ?? '',
        project: c.project ?? '',
      },
      messages: msgs.map((m) => ({
        id: m.id,
        fromAdmin: m.fromAdmin,
        authorName: m.authorName ?? (m.fromAdmin ? 'Support' : '–'),
        body: m.body,
        hasImage: !!m.imageType,
        createdAt: m.createdAt,
      })),
    };
  }

  function addMessage(
    ticketId: string,
    authorUserId: string,
    fromAdmin: boolean,
    body: string,
    image: { data: Buffer; type: string } | null,
  ) {
    const nowMs = Date.now();
    db.insert(supportMessages)
      .values({
        id: randomUUID(),
        ticketId,
        authorUserId,
        fromAdmin,
        body,
        image: image?.data ?? null,
        imageType: image?.type ?? null,
        createdAt: nowMs,
      })
      .run();
    return nowMs;
  }

  function sendImage(reply: FastifyReply, ticketId: string, messageId: string) {
    const m = db
      .select({ image: supportMessages.image, imageType: supportMessages.imageType })
      .from(supportMessages)
      .where(and(eq(supportMessages.id, messageId), eq(supportMessages.ticketId, ticketId)))
      .get();
    if (!m?.image || !m.imageType) throw notFound();
    return reply
      .header('content-type', m.imageType)
      .header('cache-control', 'private, max-age=3600')
      .header('content-disposition', 'inline')
      .send(m.image);
  }

  // ---------- Nutzer ----------
  await app.register(async (user) => {
    user.addHook('preHandler', requireAuth);

    function ownTicket(userId: string, id: string) {
      const t = db
        .select()
        .from(supportTickets)
        .where(and(eq(supportTickets.id, id), eq(supportTickets.userId, userId)))
        .get();
      if (!t) throw notFound();
      return t;
    }

    user.get('/api/support/tickets', async (req): Promise<SupportTicketSummary[]> => {
      const me = currentUser(req);
      return summaries(
        db
          .select()
          .from(supportTickets)
          .where(eq(supportTickets.userId, me.id))
          .orderBy(desc(supportTickets.updatedAt))
          .limit(100)
          .all(),
      );
    });

    user.post(
      '/api/support/tickets',
      { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } },
      async (req, reply) => {
        const me = currentUser(req);
        const input = parse(supportTicketCreateSchema, req.body);
        const image = decodeImage(input.image);
        const id = randomUUID();
        const nowMs = Date.now();
        db.transaction(() => {
          db.insert(supportTickets)
            .values({
              id,
              companyId: me.companyId,
              userId: me.id,
              category: input.category,
              subject: input.subject,
              context: input.context,
              createdAt: nowMs,
              updatedAt: nowMs,
            })
            .run();
          addMessage(id, me.id, false, input.body, image);
        });
        audit.log({
          action: 'support.created',
          actorUserId: me.id,
          actorEmail: me.email,
          companyId: me.companyId,
          targetType: 'support_ticket',
          targetId: id,
          ip: req.ip,
          details: { category: input.category },
        });
        void alertAdmins(
          ctx,
          {
            subject: `Support: ${CATEGORY_LABEL[input.category]} – ${input.subject}`,
            paragraphs: [
              `${me.name} (${me.email}${me.companyName ? `, ${me.companyName}` : ''}) schreibt:`,
              input.body.length > 1500 ? `${input.body.slice(0, 1500)} …` : input.body,
              ...(input.context.path
                ? [`Seite: ${input.context.path} · Version ${input.context.version}`]
                : []),
            ],
            path: `/admin/support/${id}`,
            linkLabel: 'Anfrage öffnen',
            tag: `support-${id}`,
          },
          logNotifyError,
        );
        const row = db.select().from(supportTickets).where(eq(supportTickets.id, id)).get()!;
        return reply.code(201).send(detail(row));
      },
    );

    user.get('/api/support/tickets/:id', async (req): Promise<SupportTicketDetail> => {
      const me = currentUser(req);
      const { id } = parse(idParams, req.params);
      const t = ownTicket(me.id, id);
      if (t.lastFromAdmin && !t.userSeen) {
        db.update(supportTickets).set({ userSeen: true }).where(eq(supportTickets.id, id)).run();
        t.userSeen = true;
      }
      return detail(t);
    });

    user.post(
      '/api/support/tickets/:id/messages',
      { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } },
      async (req): Promise<SupportTicketDetail> => {
        const me = currentUser(req);
        const { id } = parse(idParams, req.params);
        const t = ownTicket(me.id, id);
        const input = parse(supportReplySchema, req.body);
        const image = decodeImage(input.image);
        const nowMs = addMessage(id, me.id, false, input.body, image);
        // Neue Nachricht vom Nutzer öffnet eine erledigte Anfrage wieder
        db.update(supportTickets)
          .set({
            updatedAt: nowMs,
            lastFromAdmin: false,
            userSeen: true,
            status: t.status === 'done' ? 'open' : t.status,
          })
          .where(eq(supportTickets.id, id))
          .run();
        void alertAdmins(
          ctx,
          {
            subject: `Support: Rückmeldung – ${t.subject}`,
            paragraphs: [
              `${me.name} (${me.email}) hat geantwortet:`,
              input.body.length > 1500 ? `${input.body.slice(0, 1500)} …` : input.body,
            ],
            path: `/admin/support/${id}`,
            linkLabel: 'Anfrage öffnen',
            tag: `support-${id}`,
          },
          logNotifyError,
        );
        return detail(db.select().from(supportTickets).where(eq(supportTickets.id, id)).get()!);
      },
    );

    user.get('/api/support/tickets/:id/messages/:messageId/image', async (req, reply) => {
      const me = currentUser(req);
      const { id, messageId } = parse(messageParams, req.params);
      ownTicket(me.id, id);
      return sendImage(reply, id, messageId);
    });

    /** Ungelesene Antworten für das Abzeichen am Hilfe-Button */
    user.get('/api/support/unread', async (req): Promise<{ unread: number }> => {
      const me = currentUser(req);
      const [row] = db
        .select({ n: count() })
        .from(supportTickets)
        .where(
          and(
            eq(supportTickets.userId, me.id),
            eq(supportTickets.lastFromAdmin, true),
            eq(supportTickets.userSeen, false),
          ),
        )
        .all();
      return { unread: row?.n ?? 0 };
    });
  });

  // ---------- Server-Admin ----------
  await app.register(async (admin) => {
    admin.addHook('preHandler', requireSuperadmin);

    function ticket(id: string) {
      const t = db.select().from(supportTickets).where(eq(supportTickets.id, id)).get();
      if (!t) throw notFound();
      return t;
    }

    admin.get('/api/admin/support/tickets', async (req): Promise<SupportTicketSummary[]> => {
      const { status } = parse(listQuery, req.query);
      return summaries(
        db
          .select()
          .from(supportTickets)
          .where(status ? eq(supportTickets.status, status) : undefined)
          .orderBy(desc(supportTickets.updatedAt))
          .limit(300)
          .all(),
      );
    });

    /** Offene Anfragen, bei denen der Nutzer auf eine Antwort wartet */
    admin.get('/api/admin/support/pending', async (): Promise<{ pending: number }> => {
      const [row] = db
        .select({ n: count() })
        .from(supportTickets)
        .where(
          and(
            inArray(supportTickets.status, ['open', 'in_progress']),
            eq(supportTickets.lastFromAdmin, false),
          ),
        )
        .all();
      return { pending: row?.n ?? 0 };
    });

    admin.get('/api/admin/support/tickets/:id', async (req): Promise<SupportTicketDetail> => {
      const { id } = parse(idParams, req.params);
      return detail(ticket(id));
    });

    admin.post(
      '/api/admin/support/tickets/:id/messages',
      async (req): Promise<SupportTicketDetail> => {
        const me = currentUser(req);
        const { id } = parse(idParams, req.params);
        const t = ticket(id);
        const input = parse(supportReplySchema, req.body);
        const image = decodeImage(input.image);
        const nowMs = addMessage(id, me.id, true, input.body, image);
        db.update(supportTickets)
          .set({
            updatedAt: nowMs,
            lastFromAdmin: true,
            userSeen: false,
            status: t.status === 'open' ? 'in_progress' : t.status,
          })
          .where(eq(supportTickets.id, id))
          .run();
        audit.log({
          action: 'support.replied',
          actorUserId: me.id,
          actorEmail: me.email,
          companyId: t.companyId,
          targetType: 'support_ticket',
          targetId: id,
          ip: req.ip,
        });
        const author = t.userId
          ? db
              .select({ id: users.id, name: users.name, email: users.email })
              .from(users)
              .where(eq(users.id, t.userId))
              .get()
          : undefined;
        if (author) {
          if (ctx.mailer.isConfigured()) {
            ctx.mailer
              .send(
                supportReplyMail({
                  to: author.email,
                  name: author.name,
                  subject: t.subject,
                  body: input.body,
                  link: `${ctx.config.publicUrl}/support/${id}`,
                }),
              )
              .catch(logNotifyError);
          }
          void pushToUsers(
            ctx,
            [author.id],
            {
              title: 'Antwort vom Support',
              body: t.subject,
              url: `/support/${id}`,
              tag: `support-${id}`,
            },
            logNotifyError,
          );
        }
        return detail(ticket(id));
      },
    );

    admin.put(
      '/api/admin/support/tickets/:id/status',
      async (req): Promise<SupportTicketDetail> => {
        const me = currentUser(req);
        const { id } = parse(idParams, req.params);
        const { status } = parse(supportStatusSchema, req.body);
        ticket(id);
        db.update(supportTickets).set({ status }).where(eq(supportTickets.id, id)).run();
        audit.log({
          action: 'support.status',
          actorUserId: me.id,
          actorEmail: me.email,
          targetType: 'support_ticket',
          targetId: id,
          ip: req.ip,
          details: { status },
        });
        return detail(ticket(id));
      },
    );

    admin.get('/api/admin/support/tickets/:id/messages/:messageId/image', async (req, reply) => {
      const { id, messageId } = parse(messageParams, req.params);
      ticket(id);
      return sendImage(reply, id, messageId);
    });
  });

  // ---------- Web-Push (alle angemeldeten Nutzer; Admins bekommen Anfragen, Nutzer Antworten) ----------
  await app.register(async (push) => {
    push.addHook('preHandler', requireAuth);

    push.get('/api/push/key', async (): Promise<{ publicKey: string }> => ({
      publicKey: vapidKeys(ctx).publicKey,
    }));

    push.post('/api/push/subscribe', async (req) => {
      const me = currentUser(req);
      const input = parse(pushSubscribeSchema, req.body);
      const ua = String(req.headers['user-agent'] ?? '').slice(0, 300);
      db.insert(pushSubscriptions)
        .values({
          id: randomUUID(),
          userId: me.id,
          endpoint: input.endpoint,
          p256dh: input.keys.p256dh,
          auth: input.keys.auth,
          userAgent: ua,
        })
        .onConflictDoUpdate({
          target: pushSubscriptions.endpoint,
          set: { userId: me.id, p256dh: input.keys.p256dh, auth: input.keys.auth, userAgent: ua },
        })
        .run();
      return { ok: true };
    });

    push.post('/api/push/unsubscribe', async (req) => {
      const me = currentUser(req);
      const { endpoint } = parse(unsubscribeSchema, req.body);
      db.delete(pushSubscriptions)
        .where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.userId, me.id)))
        .run();
      return { ok: true };
    });

    push.post(
      '/api/push/test',
      { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
      async (req): Promise<{ sent: number }> => {
        const me = currentUser(req);
        const sent = await pushToUsers(
          ctx,
          [me.id],
          {
            title: 'GA-Planer',
            body: 'Push-Benachrichtigungen funktionieren auf diesem Gerät.',
            url: '/',
            tag: 'push-test',
          },
          logNotifyError,
        );
        return { sent };
      },
    );
  });
}
