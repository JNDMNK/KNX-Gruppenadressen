import { z } from 'zod';

export const PASSWORD_MIN_LENGTH = 10;

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, { error: 'invalid_email' })
  .pipe(z.email({ error: 'invalid_email' }));

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, { error: 'password_too_short' })
  .max(256, { error: 'password_too_long' });

export const displayNameSchema = z.string().trim().min(1, { error: 'name_required' }).max(100);

export const setupSchema = z.object({
  name: displayNameSchema,
  email: emailSchema,
  password: passwordSchema,
});
export type SetupInput = z.infer<typeof setupSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(256),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(256),
  newPassword: passwordSchema,
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const updateProfileSchema = z.object({
  name: displayNameSchema,
});
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const totpCodeSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/\s/g, ''))
  .pipe(z.string().regex(/^\d{6}$/, { error: 'invalid_totp_code' }));

export const mfaVerifySchema = z.discriminatedUnion('method', [
  z.object({ method: z.literal('totp'), code: totpCodeSchema }),
  z.object({ method: z.literal('recovery'), code: z.string().trim().min(8).max(20) }),
]);
export type MfaVerifyInput = z.infer<typeof mfaVerifySchema>;

export const totpEnableSchema = z.object({ code: totpCodeSchema });

/** Bestätigung sensibler Aktionen mit dem Passwort */
export const confirmPasswordSchema = z.object({ password: z.string().min(1).max(256) });

export const passkeyNameSchema = z.string().trim().min(1, { error: 'name_required' }).max(60);
export const passkeyRenameSchema = z.object({ name: passkeyNameSchema });
export const passkeyRegisterSchema = z.object({
  name: passkeyNameSchema.optional(),
  response: z.record(z.string(), z.unknown()),
});
export const passkeyAuthSchema = z.object({ response: z.record(z.string(), z.unknown()) });
