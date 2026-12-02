import { z } from 'zod';

export const ActionSchema = z.enum(['allow', 'redact', 'generalise', 'drop', 'block', 'log_only']);
export type Action = z.infer<typeof ActionSchema>;

export const SensitiveTypeSchema = z.enum([
  'EMAIL',
  'PHONE_IN',
  'AADHAAR',
  'PAN',
  'GSTIN',
  'IFSC',
  'UPI',
  'CARD',
  'DOB',
  'NAME',
  'ADDRESS',
  'HEALTH',
  'PASSWORD',
]);
export type SensitiveType = z.infer<typeof SensitiveTypeSchema>;

export const ChannelSchema = z.enum(['fetch', 'xhr', 'beacon', 'image', 'websocket', 'form']);
export type Channel = z.infer<typeof ChannelSchema>;

export const PolicyRuleSchema = z.object({
  match: z.string().min(1, 'Policy match rule is required'),
  defaultAction: ActionSchema,
  perType: z.record(SensitiveTypeSchema, ActionSchema).optional(),
  onUninspectable: z.enum(['allow', 'block', 'log_only']).optional(),
  onError: z.enum(['fail-open', 'fail-closed']).optional(),
});
export type PolicyRule = z.infer<typeof PolicyRuleSchema>;

export const ShadowGateConfigSchema = z
  .object({
    mode: z.enum(['enforce', 'monitor']),
    firstPartyOrigins: z.array(z.string()),
    policies: z.array(PolicyRuleSchema).min(1, 'At least one policy rule must be configured'),
    sensitiveFieldSelectors: z.array(z.string()).optional(),
    transforms: z
      .object({
        hashes: z.boolean(),
        custom: z.array(z.string()).optional(),
      })
      .optional(),
    fingerprintTtlMs: z.number().positive().optional(),
    maxFingerprints: z.number().int().positive().optional(),
    maxPayloadBytes: z.number().int().positive().optional(),
    minConfidence: z.number().min(0).max(1).optional(),
    lowConfidenceAction: z.enum(['log_only', 'allow', 'redact']).optional(),
    ner: z
      .object({
        enabled: z.boolean(),
        modelId: z.string().optional(),
        minScore: z.number().min(0).max(1).optional(),
      })
      .optional(),
    onError: z.enum(['fail-open', 'fail-closed']),
    blockResponse: z.enum(['204', 'reject']).optional(),
    panel: z.boolean().optional(),
  })
  .refine(
    (config) => {
      // Must contain a fallback policy rule matching '*' or designated as catch-all
      return config.policies.some(
        (p) =>
          p.match === '*' ||
          p.match === 'default' ||
          p.match === 'https://*/*' ||
          p.match === 'http*://*/*',
      );
    },
    {
      message: 'Configuration is missing fallback policy rule (must include a rule matching "*")',
      path: ['policies'],
    },
  );

export type ShadowGateConfig = z.infer<typeof ShadowGateConfigSchema>;

export const FindingSchema = z.object({
  type: SensitiveTypeSchema,
  via: z.enum(['taint', 'recogniser', 'ner']),
  encoding: z.string(),
  location: z.string(),
  confidence: z.number().min(0).max(1),
  reason: z.string().optional(),
});
export type Finding = z.infer<typeof FindingSchema>;

/**
 * Strict EgressEvent Schema.
 * By design and construction, this schema contains zero fields for raw payload snippets or discovered secret values.
 */
export const EgressEventSchema = z
  .object({
    id: z.string().min(1),
    ts: z.number().int().positive(),
    origin: z.string(),
    channel: ChannelSchema,
    destination: z.string(),
    findings: z.array(FindingSchema),
    action: ActionSchema,
    reason: z.string(),
    bytesBefore: z.number().nonnegative(),
    bytesAfter: z.number().nonnegative(),
    overheadMs: z.number().nonnegative(),
    inspectable: z.enum(['yes', 'partial', 'no']),
  })
  .strict(); // Disallow unknown or injected raw secret keys

export type EgressEvent = z.infer<typeof EgressEventSchema>;

export const DestinationReceiptSchema = z.object({
  destination: z.string(),
  label: z.string(),
  totalRequests: z.number().nonnegative(),
  summary: z.string(),
});
export type DestinationReceipt = z.infer<typeof DestinationReceiptSchema>;

export const ReceiptSummarySchema = z.object({
  generatedAt: z.number(),
  origin: z.string(),
  totalEvents: z.number().nonnegative(),
  actionCounts: z.record(ActionSchema, z.number().nonnegative()),
  typesProtected: z.array(SensitiveTypeSchema),
  inspectability: z.object({
    yes: z.number().nonnegative(),
    partial: z.number().nonnegative(),
    no: z.number().nonnegative(),
  }),
  perDestination: z.array(DestinationReceiptSchema).optional(),
});
export type ReceiptSummary = z.infer<typeof ReceiptSummarySchema>;

export function validateConfig(config: unknown): {
  success: boolean;
  data: ShadowGateConfig;
  error?: z.ZodError;
} {
  const result = ShadowGateConfigSchema.safeParse(config);
  if (result.success) {
    return { success: true, data: result.data };
  }
  return { success: false, data: null as any, error: result.error };
}

export function validateEgressEvent(event: unknown): {
  success: boolean;
  data: EgressEvent;
  error?: z.ZodError;
} {
  // Strip any extra fields that might contain raw secrets
  const result = z
    .object({
      id: z.string(),
      ts: z.number(),
      origin: z.string(),
      channel: ChannelSchema,
      destination: z.string(),
      findings: z.array(FindingSchema),
      action: ActionSchema,
      reason: z.string(),
      bytesBefore: z.number(),
      bytesAfter: z.number(),
      overheadMs: z.number(),
      inspectable: z.enum(['yes', 'partial', 'no']),
    })
    .safeParse(event);

  if (result.success) {
    return { success: true, data: result.data };
  }
  return { success: false, data: null as any, error: result.error };
}

export function createEgressEvent(params: {
  channel: Channel;
  destination: string;
  origin?: string;
  findings?: Finding[];
  action: Action;
  reason: string;
  bytesBefore: number;
  bytesAfter: number;
  overheadMs: number;
  inspectable: 'yes' | 'partial' | 'no';
}): EgressEvent {
  return {
    id: `sg-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
    ts: Date.now(),
    origin: params.origin ?? (typeof window !== 'undefined' ? (window.location?.origin ?? '') : ''),
    channel: params.channel,
    destination: params.destination,
    findings: params.findings ?? [],
    action: params.action,
    reason: params.reason,
    bytesBefore: params.bytesBefore,
    bytesAfter: params.bytesAfter,
    overheadMs: params.overheadMs,
    inspectable: params.inspectable,
  };
}

export function serializeEgressEvent(event: EgressEvent): string {
  // Validate and strip extra properties before JSON stringification
  const validated = validateEgressEvent(event);
  if (!validated.success) {
    throw new Error('Invalid EgressEvent structure');
  }
  return JSON.stringify(validated.data);
}
