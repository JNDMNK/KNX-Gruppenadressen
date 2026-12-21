import type { AddressRange } from './schemas/address-ranges.js';
import type { LicenseData, LicenseInfo } from './license.js';
import type {
  AddressScheme,
  FunctionTemplateData,
  MainGroup,
  RoomTemplate,
  TemplateScope,
} from './schemas/templates.js';
import type { CompanyRole, SystemRole } from './roles.js';
import type { Plan, ProjectSharing } from './schemas/projects.js';

/** Fehlerantwort aller API-Routen. `code` wird im UI über i18n übersetzt. */
export interface ApiError {
  error: string;
  code: string;
  details?: unknown;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: SystemRole;
  companyId: string | null;
  companyName: string | null;
  companyRole: CompanyRole | null;
  /** Zwei-Faktor-Anmeldung (Authenticator-App oder Passkey) eingerichtet */
  mfaEnabled: boolean;
  /** Firma schreibt 2FA vor */
  mfaRequired: boolean;
  /** 2FA vorgeschrieben, aber noch nicht eingerichtet: nur Profil/Sicherheit erreichbar */
  mfaSetupRequired: boolean;
  /** Lizenz der Firma (Server-Admins: ausgenommen, alle Module) */
  license: LicenseInfo;
}

export interface MeResponse {
  user: SessionUser | null;
  csrfToken: string;
}

export type MfaMethod = 'totp' | 'passkey' | 'recovery';

/** Antwort des Logins: entweder angemeldet oder zweiter Faktor nötig */
export type LoginResponse =
  { user: SessionUser; mfaRequired?: false } | { mfaRequired: true; methods: MfaMethod[] };

export interface PasskeyView {
  id: string;
  name: string;
  backedUp: boolean;
  createdAt: number;
  lastUsedAt: number | null;
}

export interface SecurityOverview {
  totpEnabled: boolean;
  passkeys: PasskeyView[];
  recoveryCodesLeft: number;
  mfaRequired: boolean;
  hasPassword: boolean;
  /** Origin, an die Passkeys gebunden sind (aus PUBLIC_URL) */
  passkeyOrigin: string;
  /** WebAuthn-RP-ID (Hostname aus PUBLIC_URL) */
  passkeyRpId: string;
}

export interface TotpSetup {
  secret: string;
  uri: string;
  /** QR-Code als SVG */
  qrSvg: string;
}

export interface RecoveryCodesResponse {
  recoveryCodes: string[];
}

export interface StatusResponse {
  setupRequired: boolean;
  version: string;
  mailConfigured: boolean;
  /** Testversion kann selbst registriert werden */
  registrationOpen: boolean;
  /** Dauer der Testversion in Tagen */
  trialDays: number;
}

export interface HealthResponse {
  status: 'ok';
  version: string;
  uptime: number;
}

export type InvitationStatus = 'open' | 'expired' | 'accepted' | 'revoked';

export interface InvitationView {
  id: string;
  email: string;
  role: SystemRole;
  companyId: string | null;
  companyName: string | null;
  companyRole: CompanyRole | null;
  status: InvitationStatus;
  createdAt: number;
  expiresAt: number;
  invitedBy: string | null;
}

/** Antwort beim Anlegen/Erneut-Senden einer Einladung. */
export interface InvitationCreated {
  invitation: InvitationView;
  /** Der Link wird nur hier einmalig ausgegeben (z. B. zum Kopieren, falls kein SMTP konfiguriert ist). */
  link: string;
  mailSent: boolean;
  mailError?: string;
}

export interface PublicInvitationInfo {
  email: string;
  companyName: string | null;
  role: SystemRole;
  companyRole: CompanyRole | null;
  expiresAt: number;
}

export interface UserView {
  id: string;
  email: string;
  name: string;
  role: SystemRole;
  companyId: string | null;
  companyName: string | null;
  companyRole: CompanyRole | null;
  disabled: boolean;
  totpEnabled: boolean;
  passkeyCount: number;
  lockedUntil: number | null;
  lastLoginAt: number | null;
  createdAt: number;
}

export interface CompanyView {
  id: string;
  name: string;
  enforce2fa: boolean;
  onlyCompanyTemplates: boolean;
  memberCount: number;
  adminCount: number;
  openInvitations: number;
  createdAt: number;
  license: LicenseData;
}

export interface CompanyDetail {
  company: CompanyView;
  members: UserView[];
  invitations: InvitationView[];
}

export interface SmtpSettingsView {
  configured: boolean;
  host: string;
  port: number;
  security: 'none' | 'starttls' | 'ssl';
  username: string;
  passwordSet: boolean;
  fromName: string;
  fromEmail: string;
}

// ---------- Vorlagen ----------

export interface GuidelineSummary {
  id: string;
  name: string;
  description: string;
  addressScheme: AddressScheme;
  scope: TemplateScope;
  /** Firmenname bei Firmenvorlagen */
  companyName: string | null;
  /** Darf der aktuelle Nutzer die Richtlinie ändern? */
  editable: boolean;
  /** Darf sie in Projekten verwendet werden? (false bei „nur Firmenvorlagen“) */
  usable: boolean;
  functionCount: number;
  updatedAt: number;
}

export interface FunctionTemplateView extends FunctionTemplateData {
  id: string;
  guidelineId: string;
  sortOrder: number;
  updatedAt: number;
}

export interface GuidelineDetail extends GuidelineSummary {
  mainGroups: MainGroup[];
  addressRanges: AddressRange[];
  functions: FunctionTemplateView[];
  roomTemplates: RoomTemplate[];
}

export interface TemplatesOverview {
  guidelines: GuidelineSummary[];
  /** Firma erlaubt nur Firmenvorlagen */
  onlyCompanyTemplates: boolean;
  /** Nutzer darf Firmenvorlagen anlegen/ändern */
  canEditCompany: boolean;
}

export interface ImportConflict {
  type: 'guideline' | 'function';
  name: string;
  existingId: string;
}

export interface ImportPreview {
  kind: 'guideline' | 'function';
  name: string;
  schemaVersion: number;
  appVersion: string | null;
  exportedAt: string | null;
  functionCount: number;
  objectCount: number;
  functions: { name: string; objects: number; mainGroup: number }[];
  conflicts: ImportConflict[];
}

export interface ImportResult {
  status: 'created' | 'overwritten' | 'skipped';
  kind: 'guideline' | 'function';
  guidelineId: string;
  functionId?: string;
  name: string;
}

// ---------- Projekte ----------

export type ProjectAccess = 'owner' | 'write' | 'read';

export interface ProjectSummary {
  id: string;
  name: string;
  customer: string;
  sharing: ProjectSharing;
  archived: boolean;
  access: ProjectAccess;
  ownerName: string;
  guidelineId: string | null;
  guidelineName: string | null;
  addressCount: number;
  conflictCount: number;
  updatedAt: number;
  createdAt: number;
}

export interface ProjectDetail extends ProjectSummary {
  notes: string;
  plan: Plan;
  revision: number;
  /** Darf das Projekt für die Firma freigegeben werden? (Eigentümer in einer Firma) */
  canShare: boolean;
}

export interface ProjectFunctions {
  guideline: {
    id: string;
    name: string;
    addressScheme: AddressScheme;
    scope: TemplateScope;
    addressRanges: AddressRange[];
  } | null;
  functions: FunctionTemplateView[];
  /** Raumvorlagen der Richtlinie (nur mit vorhandenen Funktionen) */
  roomTemplates: RoomTemplate[];
  /** Darf der Nutzer Raumvorlagen in der Richtlinie speichern? */
  guidelineEditable: boolean;
}

export interface PlanSaved {
  revision: number;
  addressCount: number;
  conflictCount: number;
  updatedAt: number;
}

/** Jemand anderes hat das Projekt gerade geöffnet */
export interface PresenceView {
  name: string;
  /** Derselbe Nutzer in einem anderen Tab/Gerät */
  self: boolean;
  editing: boolean;
  since: number;
}

export interface PresenceResponse {
  others: PresenceView[];
  /** Aktuelle Revision des Plans (zum Erkennen fremder Änderungen) */
  revision: number;
  updatedAt: number;
  updatedByName: string | null;
}

export interface ProjectVersionView {
  id: string;
  name: string;
  note: string;
  addressCount: number;
  /** Revision des Projekts beim Speichern der Version */
  revision: number;
  createdAt: number;
  createdByName: string | null;
  /** Automatisch angelegt (z. B. vor einer Wiederherstellung) */
  auto: boolean;
}

export interface ProjectVersionDetail extends ProjectVersionView {
  plan: Plan;
}

export interface VersionRestored {
  project: ProjectDetail;
  /** Automatisch gesicherter Stand vor der Wiederherstellung */
  backup: ProjectVersionView;
}

// ---------- Administration ----------

export type BackupKind = 'auto' | 'manual' | 'pre-restore' | 'upload';

export interface BackupView {
  name: string;
  kind: BackupKind;
  size: number;
  createdAt: number;
}

export interface BackupsOverview {
  backups: BackupView[];
  /** Aufbewahrte automatische Backups (0 = aus) */
  keep: number;
  /** Eine Wiederherstellung ist vorgemerkt und wird beim Neustart angewendet */
  restorePending: boolean;
  directory: string;
}

export interface AuditEntryView {
  id: number;
  createdAt: number;
  action: string;
  actorEmail: string | null;
  companyName: string | null;
  targetType: string | null;
  targetId: string | null;
  ip: string | null;
  details: unknown;
}

export interface AuditPage {
  entries: AuditEntryView[];
  /** id für die nächste (ältere) Seite oder null */
  nextBefore: number | null;
}

export interface AdminDashboard {
  version: string;
  node: string;
  startedAt: number;
  users: {
    total: number;
    disabled: number;
    locked: number;
    withMfa: number;
    activeLast30d: number;
  };
  companies: number;
  projects: { total: number; archived: number; addresses: number; withConflicts: number };
  guidelines: number;
  sessions: number;
  failedLogins24h: number;
  database: { size: number; file: string };
  lastBackup: BackupView | null;
  backupKeep: number;
  mailConfigured: boolean;
  appSecretFromEnv: boolean;
  recent: AuditEntryView[];
  /** Offene Punkte für den Block „Zu erledigen“ */
  todo: AdminBadges & { openInvitations: number };
}

/** Zähler an den Admin-Reitern */
export interface AdminBadges {
  /** Offene Lizenzanfragen */
  licenseRequests: number;
  /** Support-Anfragen, die auf eine Antwort warten */
  supportPending: number;
}

/** Kunden-Link (nur für Bearbeiter des Projekts sichtbar) */
export interface ProjectShareView {
  id: string;
  token: string;
  label: string;
  versionId: string | null;
  versionName: string | null;
  allowComments: boolean;
  createdAt: number;
  createdByName: string | null;
  expiresAt: number | null;
  lastViewedAt: number | null;
  viewCount: number;
  commentCount: number;
  openComments: number;
}

export interface ShareCommentView {
  id: string;
  shareId: string;
  shareLabel: string;
  roomId: string | null;
  roomName: string;
  authorName: string;
  text: string;
  createdAt: number;
  resolvedAt: number | null;
  resolvedByName: string | null;
}

/** Öffentliche Kommentaransicht (ohne interne Angaben) */
export interface PublicShareComment {
  id: string;
  roomId: string | null;
  roomName: string;
  authorName: string;
  text: string;
  createdAt: number;
  resolved: boolean;
}

/** Ansicht über einen Kunden-Link (ohne Anmeldung) */
export interface PublicShareView {
  projectName: string;
  customer: string;
  label: string;
  versionName: string | null;
  updatedAt: number;
  plan: Plan;
  allowComments: boolean;
  comments: PublicShareComment[];
}
