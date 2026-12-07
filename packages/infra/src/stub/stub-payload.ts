import { AppError, CfgSchema, KnobValuesSchema, ModelIdSchema } from '@onart/contracts';
import { z } from 'zod';

/** The largest side the stub paints; the stub manifest stays well below it. */
const MAX_SIDE = 4096;

const InputNameSchema = z.string().regex(/^[0-9a-f]{64}\.[a-z0-9]{1,5}$/);

/**
 * The stub engine's job payload, format `stub/1` (the stub adapter's `payload.ts` writes
 * it). Strict: a key the engine does not know means the adapter and engine drifted apart.
 */
const StubPayloadSchema = z.strictObject({
  format: z.literal('stub/1'),
  model: ModelIdSchema,
  pattern: z.enum(['gradient', 'mosaic', 'tint', 'patch', 'guided']),
  prompt: z.string(),
  negative: z.string(),
  seed: z.int().nonnegative(),
  width: z.int().positive().max(MAX_SIDE),
  height: z.int().positive().max(MAX_SIDE),
  steps: z.int().positive().max(1000),
  cfg: CfgSchema,
  params: KnobValuesSchema.optional(),
  refs: z.array(InputNameSchema),
  /** The staged names of each named input's pictures (`guided` paints a tile per picture), by input name; absent when the job named none. */
  images: z.record(z.string().min(1), z.array(InputNameSchema)).optional(),
  init: z.strictObject({ image: InputNameSchema, strength: z.number().min(0).max(1) }).optional(),
  mask: InputNameSchema.optional(),
  loras: z.array(z.strictObject({ name: z.string().min(1), strength: z.number() })),
  /** A relative path under `output\` without extension: `segment/segment`, no dots first. */
  output: z.string().regex(/^[A-Za-z0-9_-][A-Za-z0-9_.-]*(\/[A-Za-z0-9_-][A-Za-z0-9_.-]*)*$/),
});
/** A parsed `stub/1` payload. */
export type StubPayload = z.infer<typeof StubPayloadSchema>;

/**
 * Reads a job payload as `stub/1`; anything else is `ENGINE_FAILED` (kind `other`), as
 * ComfyUI's refusal of a bad graph would be.
 */
export const parseStubPayload = (payload: unknown): StubPayload => {
  const parsed = StubPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new AppError(
      'ENGINE_FAILED',
      `the stub engine cannot read the job: ${first?.path.join('.') ?? ''} ${first?.message ?? ''}`.trim(),
      { details: { kind: 'other' } },
    );
  }
  return parsed.data;
};
