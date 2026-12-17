import { z } from 'zod';
import { COMPANY_ROLES, SYSTEM_ROLES } from '../roles.js';
import { displayNameSchema, emailSchema, passwordSchema } from './auth.js';

export const idSchema = z.string().min(1).max(64);

export const companyNameSchema = z
  .string()
  .trim()
  .min(1, { error: 'name_required' })
  .max(120, { error: 'name_too_long' });

// ---------- SMTP ----------
export const SMTP_SECURITY = ['none', 'starttls', 'ssl'] as const;
export type SmtpSecurity = (typeof SMTP_SECURITY)[number];

export const smtpSettingsSchema = z.object({
  host: z.string().trim().min(1, { error: 'smtp_host_required' }).max(255),
  port: z.coerce.number().int().min(1).max(65535),
  security: z.enum(SMTP_SECURITY),
  username: z.string().trim().max(255).default(''),
  /** undefined = unverändert lassen, '' = löschen */
  password: z.string().max(1024).optional(),
  fromName: z.string().trim().max(120).default('GA-Planer'),
  fromEmail: emailSchema,
});
export type SmtpSettingsInput = z.input<typeof smtpSettingsSchema>;

export const testMailSchema = z.object({ to: emailSchema });

// ---------- Firmen ----------
export const createCompanySchema = z.object({
  name: companyNameSchema,
  /** E-Mail des ersten Firmen-Admins: bestehender Einzelnutzer wird zugeordnet, sonst eingeladen. */
  adminEmail: emailSchema.optional(),
});
export type CreateCompanyInput = z.input<typeof createCompanySchema>;

export const updateCompanySchema = z.object({
  name: companyNameSchema.optional(),
  enforce2fa: z.boolean().optional(),
  onlyCompanyTemplates: z.boolean().optional(),
});
export type UpdateCompanyInput = z.input<typeof updateCompanySchema>;

export const companySettingsSchema = z.object({
  name: companyNameSchema.optional(),
  enforce2fa: z.boolean().optional(),
  onlyCompanyTemplates: z.boolean().optional(),
});
export type CompanySettingsInput = z.input<typeof companySettingsSchema>;

// ---------- Einladungen ----------
export const adminInviteSchema = z
  .object({
    email: emailSchema,
    role: z.enum(SYSTEM_ROLES).default('user'),
    companyId: idSchema.nullable().default(null),
    companyRole: z.enum(COMPANY_ROLES).nullable().default(null),
  })
  .transform((v) => ({
    ...v,
    companyRole: v.companyId ? (v.companyRole ?? 'member') : null,
  }));
export type AdminInviteInput = z.input<typeof adminInviteSchema>;

export const companyInviteSchema = z.object({
  email: emailSchema,
  companyRole: z.enum(COMPANY_ROLES).default('member'),
});
export type CompanyInviteInput = z.input<typeof companyInviteSchema>;

export const acceptInvitationSchema = z.object({
  name: displayNameSchema,
  password: passwordSchema,
});
export type AcceptInvitationInput = z.input<typeof acceptInvitationSchema>;

// ---------- Nutzer ----------
export const adminUpdateUserSchema = z.object({
  role: z.enum(SYSTEM_ROLES).optional(),
  companyId: idSchema.nullable().optional(),
  companyRole: z.enum(COMPANY_ROLES).nullable().optional(),
  disabled: z.boolean().optional(),
  name: displayNameSchema.optional(),
});
export type AdminUpdateUserInput = z.input<typeof adminUpdateUserSchema>;

export const updateMemberSchema = z.object({
  companyRole: z.enum(COMPANY_ROLES),
});

// ---------- Passwort vergessen ----------
export const forgotPasswordSchema = z.object({ email: emailSchema });
export const resetPasswordSchema = z.object({ password: passwordSchema });
