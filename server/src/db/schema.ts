import { sql } from 'drizzle-orm';
import { blob, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type {
  AddressRange,
  DeviceProfile,
  PlanInput,
  RoomTemplate,
  TemplateObject,
} from '@ga-planer/shared';

/**
 * Hinweis zur Portierbarkeit (PostgreSQL): IDs sind Text-UUIDs, Zeitstempel sind
 * Millisekunden seit Epoch (integer), Booleans sind integer(mode: 'boolean').
 * So lässt sich das Schema 1:1 auf pg-core übertragen.
 */
const now = sql`(cast(unixepoch('subsecond') * 1000 as integer))`;

export const companies = sqliteTable('companies', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  enforce2fa: integer('enforce_2fa', { mode: 'boolean' }).notNull().default(false),
  onlyCompanyTemplates: integer('only_company_templates', { mode: 'boolean' })
    .notNull()
    .default(false),
  /** Lizenz: trial, solo, company, custom. Bestehende Firmen bleiben unbegrenzt (custom). */
  licensePlan: text('license_plan', { enum: ['trial', 'solo', 'company', 'custom'] })
    .notNull()
    .default('custom'),
  licenseSeats: integer('license_seats').notNull().default(5),
  /** Ablauf (ms), null = unbegrenzt */
  licenseUntil: integer('license_until'),
  licenseModules: text('license_modules', { mode: 'json' })
    .$type<string[]>()
    .notNull()
    .default(sql`'["csv","print","catalogs","ets"]'`),
  /** Zuletzt verschickte Ablauf-Erinnerung ("<until>:<tage>"), damit sie nur einmal kommt */
  licenseReminder: text('license_reminder'),
  /** Katalog-Quelle, die Mitglieder zuerst sehen (null = alle) */
  catalogDefaultSource: text('catalog_default_source', {
    enum: ['all', 'global', 'company', 'personal'],
  }),
  createdAt: integer('created_at').notNull().default(now),
  updatedAt: integer('updated_at').notNull().default(now),
});

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    passwordHash: text('password_hash'),
    role: text('role', { enum: ['superadmin', 'user'] })
      .notNull()
      .default('user'),
    companyId: text('company_id').references(() => companies.id, { onDelete: 'set null' }),
    companyRole: text('company_role', { enum: ['admin', 'member'] }),
    disabled: integer('disabled', { mode: 'boolean' }).notNull().default(false),
    failedLoginCount: integer('failed_login_count').notNull().default(0),
    lockedUntil: integer('locked_until'),
    totpSecretEnc: text('totp_secret_enc'),
    totpEnabled: integer('totp_enabled', { mode: 'boolean' }).notNull().default(false),
    /** Zuletzt akzeptierter TOTP-Zeitschritt (verhindert die Wiederverwendung eines Codes) */
    totpLastStep: integer('totp_last_step'),
    lastLoginAt: integer('last_login_at'),
    createdAt: integer('created_at').notNull().default(now),
    updatedAt: integer('updated_at').notNull().default(now),
  },
  (t) => [uniqueIndex('users_email_idx').on(t.email), index('users_company_idx').on(t.companyId)],
);

export const sessions = sqliteTable(
  'sessions',
  {
    /** SHA-256 des Session-Tokens; das Token selbst steht nur im Cookie. */
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    ip: text('ip'),
    userAgent: text('user_agent'),
    createdAt: integer('created_at').notNull().default(now),
    lastSeenAt: integer('last_seen_at').notNull().default(now),
    expiresAt: integer('expires_at').notNull(),
  },
  (t) => [index('sessions_user_idx').on(t.userId), index('sessions_expires_idx').on(t.expiresAt)],
);

/** Passkeys (WebAuthn-Zugangsdaten) eines Nutzers */
export const webauthnCredentials = sqliteTable(
  'webauthn_credentials',
  {
    /** Credential-ID (base64url) */
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** Öffentlicher Schlüssel (COSE, base64url) */
    publicKey: text('public_key').notNull(),
    counter: integer('counter').notNull().default(0),
    transports: text('transports', { mode: 'json' }).$type<string[]>().notNull().default([]),
    backedUp: integer('backed_up', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at').notNull().default(now),
    lastUsedAt: integer('last_used_at'),
  },
  (t) => [index('webauthn_user_idx').on(t.userId)],
);

/** Einmal verwendbare Wiederherstellungscodes für die Zwei-Faktor-Anmeldung */
export const recoveryCodes = sqliteTable(
  'recovery_codes',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull(),
    createdAt: integer('created_at').notNull().default(now),
    usedAt: integer('used_at'),
  },
  (t) => [index('recovery_codes_user_idx').on(t.userId)],
);

export const auditLog = sqliteTable(
  'audit_log',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    createdAt: integer('created_at').notNull().default(now),
    actorUserId: text('actor_user_id'),
    actorEmail: text('actor_email'),
    companyId: text('company_id'),
    action: text('action').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    ip: text('ip'),
    details: text('details', { mode: 'json' }),
  },
  (t) => [index('audit_created_idx').on(t.createdAt), index('audit_action_idx').on(t.action)],
);

export const invitations = sqliteTable(
  'invitations',
  {
    id: text('id').primaryKey(),
    /** SHA-256 des Einladungs-Tokens; das Token steht nur im Link. */
    tokenHash: text('token_hash').notNull(),
    email: text('email').notNull(),
    role: text('role', { enum: ['superadmin', 'user'] })
      .notNull()
      .default('user'),
    companyId: text('company_id').references(() => companies.id, { onDelete: 'cascade' }),
    companyRole: text('company_role', { enum: ['admin', 'member'] }),
    invitedByUserId: text('invited_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: integer('created_at').notNull().default(now),
    expiresAt: integer('expires_at').notNull(),
    acceptedAt: integer('accepted_at'),
    acceptedUserId: text('accepted_user_id'),
    revokedAt: integer('revoked_at'),
  },
  (t) => [
    uniqueIndex('invitations_token_idx').on(t.tokenHash),
    index('invitations_email_idx').on(t.email),
    index('invitations_company_idx').on(t.companyId),
  ],
);

export const passwordResets = sqliteTable(
  'password_resets',
  {
    id: text('id').primaryKey(),
    tokenHash: text('token_hash').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at').notNull().default(now),
    expiresAt: integer('expires_at').notNull(),
    usedAt: integer('used_at'),
  },
  (t) => [uniqueIndex('password_resets_token_idx').on(t.tokenHash)],
);

/**
 * Richtlinie (Vorlage): gehört entweder einem Nutzer (persönlich) oder einer Firma.
 * Genau eines von ownerUserId/ownerCompanyId ist gesetzt.
 */
export const guidelines = sqliteTable(
  'guidelines',
  {
    id: text('id').primaryKey(),
    ownerUserId: text('owner_user_id').references(() => users.id, { onDelete: 'cascade' }),
    ownerCompanyId: text('owner_company_id').references(() => companies.id, {
      onDelete: 'cascade',
    }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    addressScheme: text('address_scheme', { enum: ['three_level', 'two_level'] })
      .notNull()
      .default('three_level'),
    mainGroups: text('main_groups', { mode: 'json' })
      .$type<{ number: number; name: string }[]>()
      .notNull(),
    /** Raumvorlagen; Funktionen über ihren Namen referenziert */
    roomTemplates: text('room_templates', { mode: 'json' })
      .$type<RoomTemplate[]>()
      .notNull()
      .default(sql`'[]'`),
    /** Gerätenummern-Bereiche nach Gerätetyp */
    addressRanges: text('address_ranges', { mode: 'json' })
      .$type<AddressRange[]>()
      .notNull()
      .default(sql`'[]'`),
    createdByUserId: text('created_by_user_id'),
    createdAt: integer('created_at').notNull().default(now),
    updatedAt: integer('updated_at').notNull().default(now),
  },
  (t) => [
    index('guidelines_user_idx').on(t.ownerUserId),
    index('guidelines_company_idx').on(t.ownerCompanyId),
  ],
);

export const functionTemplates = sqliteTable(
  'function_templates',
  {
    id: text('id').primaryKey(),
    guidelineId: text('guideline_id')
      .notNull()
      .references(() => guidelines.id, { onDelete: 'cascade' }),
    sortOrder: integer('sort_order').notNull().default(0),
    name: text('name').notNull(),
    abbreviation: text('abbreviation').notNull().default(''),
    color: text('color').notNull().default('#3E8E63'),
    icon: text('icon').notNull().default('generic'),
    mainGroup: integer('main_group').notNull(),
    middleGroupMode: text('middle_group_mode', { enum: ['fixed', 'per_floor', 'per_room', 'free'] })
      .notNull()
      .default('fixed'),
    middleGroup: integer('middle_group'),
    middleGroupName: text('middle_group_name').notNull().default(''),
    /** Geordnete Objektliste (JSON) */
    objects: text('objects', { mode: 'json' }).$type<TemplateObject[]>().notNull(),
    reservePerInstance: integer('reserve_per_instance').notNull().default(0),
    reserveAtEnd: integer('reserve_at_end').notNull().default(0),
    /** Eigene Namen der Reserven (JSON-Liste) */
    reserveNames: text('reserve_names', { mode: 'json' }).$type<string[]>().notNull().default([]),
    reserveEndNames: text('reserve_end_names', { mode: 'json' })
      .$type<string[]>()
      .notNull()
      .default([]),
    namePattern: text('name_pattern').notNull().default('{name}{suffix}'),
    createdAt: integer('created_at').notNull().default(now),
    updatedAt: integer('updated_at').notNull().default(now),
  },
  (t) => [index('function_templates_guideline_idx').on(t.guidelineId, t.sortOrder)],
);

export const projects = sqliteTable(
  'projects',
  {
    id: text('id').primaryKey(),
    ownerUserId: text('owner_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Richtlinie, aus der neue Positionen gewählt werden (Positionen enthalten eine Kopie der Vorlage) */
    guidelineId: text('guideline_id').references(() => guidelines.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    customer: text('customer').notNull().default(''),
    notes: text('notes').notNull().default(''),
    sharing: text('sharing', { enum: ['private', 'company_read', 'company_write'] })
      .notNull()
      .default('private'),
    archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
    /** Planungsdokument (Gebäude, Positionen, manuelle Änderungen) als JSON */
    plan: text('plan', { mode: 'json' }).$type<PlanInput>().notNull(),
    /** Wird bei jedem Speichern erhöht (Schutz vor parallelem Überschreiben) */
    revision: integer('revision').notNull().default(0),
    addressCount: integer('address_count').notNull().default(0),
    /** Anzahl Konflikte beim letzten Speichern (null = noch nicht berechnet) */
    conflictCount: integer('conflict_count'),
    updatedByUserId: text('updated_by_user_id'),
    createdAt: integer('created_at').notNull().default(now),
    updatedAt: integer('updated_at').notNull().default(now),
  },
  (t) => [index('projects_owner_idx').on(t.ownerUserId)],
);

/** Benannte Stände eines Projekts (z. B. „Angebot“, „Ausführung“) */
export const projectVersions = sqliteTable(
  'project_versions',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    note: text('note').notNull().default(''),
    plan: text('plan', { mode: 'json' }).$type<PlanInput>().notNull(),
    revision: integer('revision').notNull().default(0),
    addressCount: integer('address_count').notNull().default(0),
    /** Automatisch angelegt (vor einer Wiederherstellung) */
    auto: integer('auto', { mode: 'boolean' }).notNull().default(false),
    createdByUserId: text('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: integer('created_at').notNull().default(now),
  },
  (t) => [index('project_versions_project_idx').on(t.projectId, t.createdAt)],
);

/**
 * Kunden-Link: Lesezugriff auf ein Projekt (aktueller Stand oder feste Version) ohne Konto.
 * Das Token wird im Klartext gespeichert, damit Bearbeiter den Link jederzeit erneut kopieren
 * können; es gewährt nur Lesezugriff auf Daten, die ohnehin in derselben Datenbank liegen.
 */
export const projectShares = sqliteTable(
  'project_shares',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    token: text('token').notNull(),
    label: text('label').notNull().default(''),
    versionId: text('version_id').references(() => projectVersions.id, { onDelete: 'cascade' }),
    allowComments: integer('allow_comments', { mode: 'boolean' }).notNull().default(true),
    createdByUserId: text('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: integer('created_at').notNull().default(now),
    expiresAt: integer('expires_at'),
    lastViewedAt: integer('last_viewed_at'),
    viewCount: integer('view_count').notNull().default(0),
  },
  (t) => [
    uniqueIndex('project_shares_token_idx').on(t.token),
    index('project_shares_project_idx').on(t.projectId),
  ],
);

/** Kommentare von Kunden über einen Kunden-Link */
export const shareComments = sqliteTable(
  'share_comments',
  {
    id: text('id').primaryKey(),
    shareId: text('share_id')
      .notNull()
      .references(() => projectShares.id, { onDelete: 'cascade' }),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    roomId: text('room_id'),
    /** Raumname zum Zeitpunkt des Kommentars (Raum kann später umbenannt/gelöscht werden) */
    roomName: text('room_name').notNull().default(''),
    authorName: text('author_name').notNull(),
    text: text('text').notNull(),
    createdAt: integer('created_at').notNull().default(now),
    resolvedAt: integer('resolved_at'),
    resolvedByUserId: text('resolved_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
  },
  (t) => [
    index('share_comments_project_idx').on(t.projectId, t.createdAt),
    index('share_comments_share_idx').on(t.shareId),
  ],
);

/**
 * Aktoren-Katalog: persönlich (ownerUserId) oder für die Firma (ownerCompanyId).
 * Preise in Cent, damit keine Rundungsfehler entstehen.
 */
export const deviceCatalog = sqliteTable(
  'device_catalog',
  {
    id: text('id').primaryKey(),
    ownerUserId: text('owner_user_id').references(() => users.id, { onDelete: 'cascade' }),
    ownerCompanyId: text('owner_company_id').references(() => companies.id, {
      onDelete: 'cascade',
    }),
    manufacturer: text('manufacturer').notNull(),
    name: text('name').notNull(),
    article: text('article').notNull().default(''),
    type: text('type', {
      enum: ['switch', 'dimmer', 'dali', 'blind', 'heating', 'input', 'sensor', 'system', 'other'],
    })
      .notNull()
      .default('switch'),
    channels: integer('channels').notNull(),
    /** Teilungseinheiten × 10 (erlaubt halbe TE ohne Gleitkomma) */
    teTenths: integer('te_tenths'),
    /** Stromaufnahme vom Bus in mA × 10 */
    busMaTenths: integer('bus_ma_tenths'),
    priceBuyCents: integer('price_buy_cents'),
    priceListCents: integer('price_list_cents'),
    description: text('description').notNull().default(''),
    /** Geräteprofil (Kommunikationsobjekte) aus einer KNX-Produktdatei, JSON */
    profile: text('profile', { mode: 'json' }).$type<DeviceProfile>(),
    createdAt: integer('created_at').notNull().default(now),
    updatedAt: integer('updated_at').notNull().default(now),
  },
  (t) => [
    index('device_catalog_user_idx').on(t.ownerUserId),
    index('device_catalog_company_idx').on(t.ownerCompanyId),
  ],
);

/** Eigene Preise einer Firma für Artikel des vorgefertigten Katalogs (in Cent) */
export const catalogPrices = sqliteTable(
  'catalog_prices',
  {
    companyId: text('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    itemId: text('item_id')
      .notNull()
      .references(() => deviceCatalog.id, { onDelete: 'cascade' }),
    priceBuyCents: integer('price_buy_cents'),
    priceListCents: integer('price_list_cents'),
    updatedAt: integer('updated_at').notNull().default(now),
  },
  (t) => [uniqueIndex('catalog_prices_company_item_idx').on(t.companyId, t.itemId)],
);
export type CatalogPriceRow = typeof catalogPrices.$inferSelect;

/** Favoriten (Standardsortiment) je Nutzer */
export const catalogFavorites = sqliteTable(
  'catalog_favorites',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    itemId: text('item_id')
      .notNull()
      .references(() => deviceCatalog.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at').notNull().default(now),
  },
  (t) => [uniqueIndex('catalog_favorites_user_item_idx').on(t.userId, t.itemId)],
);

/** Lizenzanfragen von Firmen an den Server-Admin */
export const licenseRequests = sqliteTable(
  'license_requests',
  {
    id: text('id').primaryKey(),
    companyId: text('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
    plan: text('plan', { enum: ['trial', 'solo', 'company', 'custom'] }).notNull(),
    seats: integer('seats').notNull(),
    modules: text('modules', { mode: 'json' }).$type<string[]>().notNull(),
    message: text('message').notNull().default(''),
    status: text('status', { enum: ['open', 'done', 'rejected'] })
      .notNull()
      .default('open'),
    createdAt: integer('created_at').notNull().default(now),
    handledAt: integer('handled_at'),
    handledByUserId: text('handled_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
  },
  (t) => [
    index('license_requests_company_idx').on(t.companyId),
    index('license_requests_status_idx').on(t.status),
  ],
);

/** Schlüssel/Wert-Einstellungen des Servers (SMTP, globale Optionen …). */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).notNull(),
  updatedAt: integer('updated_at').notNull().default(now),
});

export type User = typeof users.$inferSelect;
export type DeviceCatalogRow = typeof deviceCatalog.$inferSelect;
export type ProjectShare = typeof projectShares.$inferSelect;
export type ShareComment = typeof shareComments.$inferSelect;
export type Company = typeof companies.$inferSelect;
export type LicenseRequestRow = typeof licenseRequests.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type Invitation = typeof invitations.$inferSelect;
export type Guideline = typeof guidelines.$inferSelect;
export type FunctionTemplate = typeof functionTemplates.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type ProjectVersion = typeof projectVersions.$inferSelect;
export type WebauthnCredential = typeof webauthnCredentials.$inferSelect;

/** Web-Push-Abos (je Gerät/Browser) – derzeit nur für Server-Admins */
export const pushSubscriptions = sqliteTable(
  'push_subscriptions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    endpoint: text('endpoint').notNull(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    userAgent: text('user_agent').notNull().default(''),
    createdAt: integer('created_at').notNull().default(now),
  },
  (t) => [
    uniqueIndex('push_subscriptions_endpoint_idx').on(t.endpoint),
    index('push_subscriptions_user_idx').on(t.userId),
  ],
);

/** Support-Anfragen von Nutzern an die Server-Admins */
export const supportTickets = sqliteTable(
  'support_tickets',
  {
    id: text('id').primaryKey(),
    companyId: text('company_id').references(() => companies.id, { onDelete: 'set null' }),
    userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
    category: text('category', { enum: ['bug', 'question', 'wish', 'license'] }).notNull(),
    subject: text('subject').notNull(),
    status: text('status', { enum: ['open', 'in_progress', 'done'] })
      .notNull()
      .default('open'),
    /** Version, Seite, Browser, Projekt beim Absenden */
    context: text('context', { mode: 'json' }).$type<Record<string, string>>().notNull(),
    /** Wer zuletzt geschrieben hat: Nutzer wartet auf Antwort bzw. Admin hat geantwortet */
    lastFromAdmin: integer('last_from_admin', { mode: 'boolean' }).notNull().default(false),
    /** Nutzer hat die letzte Admin-Antwort gelesen */
    userSeen: integer('user_seen', { mode: 'boolean' }).notNull().default(true),
    createdAt: integer('created_at').notNull().default(now),
    updatedAt: integer('updated_at').notNull().default(now),
  },
  (t) => [
    index('support_tickets_user_idx').on(t.userId),
    index('support_tickets_status_idx').on(t.status),
  ],
);

export const supportMessages = sqliteTable(
  'support_messages',
  {
    id: text('id').primaryKey(),
    ticketId: text('ticket_id')
      .notNull()
      .references(() => supportTickets.id, { onDelete: 'cascade' }),
    authorUserId: text('author_user_id').references(() => users.id, { onDelete: 'set null' }),
    fromAdmin: integer('from_admin', { mode: 'boolean' }).notNull().default(false),
    body: text('body').notNull(),
    /** Optionaler Screenshot (JPEG/PNG, max. ca. 1,5 MB) */
    image: blob('image', { mode: 'buffer' }),
    imageType: text('image_type'),
    createdAt: integer('created_at').notNull().default(now),
  },
  (t) => [index('support_messages_ticket_idx').on(t.ticketId)],
);

export type SupportTicketRow = typeof supportTickets.$inferSelect;
export type SupportMessageRow = typeof supportMessages.$inferSelect;
