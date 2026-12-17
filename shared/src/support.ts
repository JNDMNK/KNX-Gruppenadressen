import { z } from 'zod';

/** Support-Anfragen: Nutzer schreiben dem Server-Admin (Fehler, Fragen, Wünsche, Lizenz). */
export const SUPPORT_CATEGORIES = ['bug', 'question', 'wish', 'license'] as const;
export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number];

export const SUPPORT_STATUS = ['open', 'in_progress', 'done'] as const;
export type SupportStatus = (typeof SUPPORT_STATUS)[number];

/** Screenshot: höchstens 1,5 MB, nur JPEG/PNG (wird im Browser verkleinert) */
export const SUPPORT_IMAGE_MAX_BYTES = 1_500_000;
export const SUPPORT_IMAGE_TYPES = ['image/jpeg', 'image/png'] as const;

export const supportImageSchema = z.object({
  type: z.enum(SUPPORT_IMAGE_TYPES),
  /** base64 ohne data:-Präfix */
  data: z
    .string()
    .max(Math.ceil((SUPPORT_IMAGE_MAX_BYTES * 4) / 3) + 4)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/),
});
export type SupportImageInput = z.infer<typeof supportImageSchema>;

const contextSchema = z
  .object({
    version: z.string().max(40).default(''),
    path: z.string().max(300).default(''),
    userAgent: z.string().max(400).default(''),
    project: z.string().max(200).default(''),
  })
  .prefault({});

export const supportTicketCreateSchema = z.object({
  category: z.enum(SUPPORT_CATEGORIES),
  subject: z.string().trim().min(3).max(150),
  body: z.string().trim().min(5).max(5000),
  context: contextSchema,
  image: supportImageSchema.nullable().default(null),
});
export type SupportTicketCreateInput = z.input<typeof supportTicketCreateSchema>;

export const supportReplySchema = z.object({
  body: z.string().trim().min(1).max(5000),
  image: supportImageSchema.nullable().default(null),
});
export type SupportReplyInput = z.input<typeof supportReplySchema>;

export const supportStatusSchema = z.object({ status: z.enum(SUPPORT_STATUS) });

export interface SupportMessageView {
  id: string;
  fromAdmin: boolean;
  authorName: string;
  body: string;
  hasImage: boolean;
  createdAt: number;
}

export interface SupportTicketSummary {
  id: string;
  category: SupportCategory;
  subject: string;
  status: SupportStatus;
  userName: string;
  userEmail: string;
  companyName: string;
  /** Letzte Nachricht stammt vom Admin */
  lastFromAdmin: boolean;
  /** Nutzer hat die letzte Admin-Antwort noch nicht gelesen */
  unread: boolean;
  messageCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface SupportTicketDetail extends SupportTicketSummary {
  context: { version: string; path: string; userAgent: string; project: string };
  messages: SupportMessageView[];
}

/** Erkennt JPEG/PNG an den ersten Bytes (der angegebene Typ allein reicht nicht). */
export function sniffImageType(bytes: Uint8Array): 'image/jpeg' | 'image/png' | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= 8 && png.every((b, i) => bytes[i] === b)) return 'image/png';
  return null;
}

/** Push-Abo aus PushSubscription.toJSON() */
export const pushSubscribeSchema = z.object({
  endpoint: z.string().url().max(1000).startsWith('https://'),
  keys: z.object({
    p256dh: z.string().min(10).max(200),
    auth: z.string().min(8).max(100),
  }),
});
export type PushSubscribeInput = z.infer<typeof pushSubscribeSchema>;
