import { z } from 'zod';

/**
 * The WebSocket messages the driver reads (ComfyUI v0.40.0, recorded in
 * `fixtures/`). Lenient: ComfyUI adds keys (timestamps, metadata) freely. Every one of them
 * names its `prompt_id`; others (`status`, previews) are ignored.
 */
const prompted = <K extends string, T extends z.ZodRawShape>(type: K, shape: T) =>
  z.object({ type: z.literal(type), data: z.looseObject({ prompt_id: z.string(), ...shape }) });

const OutputImageSchema = z.looseObject({
  filename: z.string().min(1),
  subfolder: z.string(),
  type: z.string(),
});

/** A node's UI output: lists of files under any key (`images`, `gifs`, `audio`…). */
const NodeOutputSchema = z.record(z.string(), z.unknown());

const ComfyMessageSchema = z.discriminatedUnion('type', [
  prompted('execution_start', {}),
  prompted('execution_cached', { nodes: z.array(z.string()) }),
  prompted('executing', { node: z.string().nullable() }),
  prompted('progress', {
    value: z.number(),
    max: z.number(),
    node: z.string().nullable().optional(),
  }),
  prompted('progress_state', {
    nodes: z.record(
      z.string(),
      z.looseObject({ value: z.number(), max: z.number(), state: z.string() }),
    ),
  }),
  prompted('executed', { node: z.string(), output: NodeOutputSchema.nullable() }),
  prompted('execution_success', {}),
  // ours (`onart_ops`): the sampler stopped early at a step boundary; the graph goes on to the VAE and the save
  prompted('onart.skipped', { steps_done: z.number(), steps_total: z.number() }),
  prompted('execution_interrupted', {
    node_id: z.string().optional(),
    node_type: z.string().optional(),
  }),
  prompted('execution_error', {
    node_id: z.string().optional(),
    node_type: z.string().optional(),
    exception_message: z.string().optional(),
    exception_type: z.string().optional(),
  }),
]);

/** One message the driver acts on. */
export type ComfyMessage = z.infer<typeof ComfyMessageSchema>;

/** The `execution_error` payload. */
export type ExecutionErrorData = Extract<ComfyMessage, { type: 'execution_error' }>['data'];

/** Parses a text frame; undefined for a message the driver does not act on, or bad JSON. */
export const parseComfyMessage = (text: string): ComfyMessage | undefined => {
  try {
    const parsed = ComfyMessageSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
};

/** A file a node reported: `{ filename, subfolder, type }` (`output`, `temp` or `input`). */
export type OutputImage = z.infer<typeof OutputImageSchema>;

/** The files in a node's UI output, under any key. */
export const outputFiles = (output: unknown): OutputImage[] => {
  const parsed = NodeOutputSchema.safeParse(output);
  if (!parsed.success) {
    return [];
  }
  return Object.values(parsed.data).flatMap((list) =>
    Array.isArray(list)
      ? list.flatMap((item) => {
          const file = OutputImageSchema.safeParse(item);
          return file.success ? [file.data] : [];
        })
      : [],
  );
};

const HistoryEntrySchema = z.looseObject({
  outputs: z.record(z.string(), z.unknown()),
});

/** `GET /history/<id>` → node id → its UI output; undefined when the prompt is not there. */
export const historyOutputs = (
  body: unknown,
  promptId: string,
): Record<string, unknown> | undefined => {
  const parsed = z.record(z.string(), HistoryEntrySchema).safeParse(body);
  return parsed.success ? parsed.data[promptId]?.outputs : undefined;
};

const QueueSchema = z.looseObject({
  queue_running: z.array(z.array(z.unknown())).optional(),
  queue_pending: z.array(z.array(z.unknown())).optional(),
});

/**
 * `GET /queue` → whether the prompt is still running or pending (each entry is
 * `[number, prompt_id, …]`); undefined when the body is not a queue listing.
 */
export const queueHolds = (body: unknown, promptId: string): boolean | undefined => {
  const parsed = QueueSchema.safeParse(body);
  if (!parsed.success) {
    return undefined;
  }
  return [...(parsed.data.queue_running ?? []), ...(parsed.data.queue_pending ?? [])].some(
    (entry) => entry[1] === promptId,
  );
};

const PromptAcceptedSchema = z.looseObject({ prompt_id: z.string() });

const PromptRejectedSchema = z.looseObject({
  error: z.looseObject({ type: z.string().optional(), message: z.string().optional() }).optional(),
  node_errors: z
    .record(
      z.string(),
      z.looseObject({
        class_type: z.string().optional(),
        errors: z.array(
          z.looseObject({ message: z.string().optional(), details: z.string().optional() }),
        ),
      }),
    )
    .optional(),
});

/** The answer to `POST /prompt`: accepted (with its id) or not. */
export const isPromptAccepted = (body: unknown): boolean =>
  PromptAcceptedSchema.safeParse(body).success;

/** A 400 from `POST /prompt`: the top error and each node's first error. */
export const parsePromptRejection = (body: unknown): z.infer<typeof PromptRejectedSchema> => {
  const parsed = PromptRejectedSchema.safeParse(body);
  return parsed.success ? parsed.data : {};
};
