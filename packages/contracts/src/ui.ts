import { z } from 'zod';

import {
  AssetIdSchema,
  CollectionIdSchema,
  FrameIdSchema,
  ProjectIdSchema,
  WorkspaceIdSchema,
} from './ids.ts';
import { KnobValuesSchema } from './knob.ts';
import { HELPER_KINDS } from './helper-hub.ts';
import { MAX_REQUEST_SIZE } from './request.ts';

/** How long `ui.command` waits for the window's `ui.reply` before it says `no-window` (ms). */
export const UI_REPLY_WAIT_MS = 3000;

/** A window ignores a `ui.command` event older than this (ms): a stream that resumes replays nothing. */
export const UI_COMMAND_MAX_AGE_MS = 5000;

/** A window sends the front's log in batches this often (ms). */
export const UI_LOG_BATCH_MS = 2000;

/** The most lines of the front's log a window sends in a minute; the rest are dropped. */
export const UI_LOG_LINES_PER_MINUTE = 50;

/** The longest line of the front's log the studio keeps (characters); a longer one is cut by the window. */
export const UI_LOG_LINE_MAX = 2000;

/** The types of «Локальні моделі» a `window show --catalog` opens: the image models, the LoRAs, the assistant's models and the helper models' kinds. */
export const UI_CATALOGS = ['models', 'loras', 'llm', ...HELPER_KINDS] as const;

/** Why a window did not do what `ui.command` asked: the closed set of `UiResult.reason`. */
export const UI_REASONS = [
  /** No window answered in {@link UI_REPLY_WAIT_MS}. */
  'no-window',
  /** The anonymous session is on screen: the window acts on nothing and says nothing else. */
  'busy',
  /** The window is not in the shell (a browser tab): it cannot raise or close itself. */
  'no-shell',
  /** Something named is not there (a workspace, a collection, a frame, a model) or not in the open one. */
  'not-found',
  /** The window could not do it as asked (a value the panel does not take). */
  'refused',
  /** The history has nothing to flip, or no such row. */
  'nothing',
] as const;

/** Why a window did not do what was asked. */
export type UiReason = (typeof UI_REASONS)[number];

/** The fields `window fill` puts into the open panel. Each given field replaces the panel's; the rest stays. */
export const UiFillSchema = z.strictObject({
  /** The prompt text. */
  prompt: z.string().max(100_000).optional(),
  /** The negative prompt; a non-empty text opens the negative field. */
  negative: z.string().max(100_000).optional(),
  /** A model id (`onart models`): the panel switches to it and starts on its default profile. */
  model: z.string().min(1).optional(),
  /** A profile of the model in the panel (a built-in profile's name or a saved profile's id). */
  profile: z.string().min(1).optional(),
  /** A ratio tile, `4:5` or `16:9`. */
  aspect: z.string().min(1).max(32).optional(),
  /** «Розмір»: the pixel count of a `size × size` square the ratio is laid on. */
  size: z.int().positive().max(MAX_REQUEST_SIZE).optional(),
  /** An exact width and height in px (both or none). */
  width: z.int().positive().max(MAX_REQUEST_SIZE).optional(),
  height: z.int().positive().max(MAX_REQUEST_SIZE).optional(),
  /** Frames per request. */
  count: z.int().positive().max(64).optional(),
  /** A seed (digits); setting it fixes it. */
  seed: z
    .string()
    .regex(/^\d{1,20}$/)
    .optional(),
  steps: z.int().positive().max(1000).optional(),
  cfg: z.number().min(0).max(100).optional(),
  sampler: z.string().min(1).max(64).optional(),
  scheduler: z.string().min(1).max(64).optional(),
  /** The model's own knobs by name. */
  params: KnobValuesSchema.optional(),
  /** The LoRAs the panel holds after the fill (replacing the ones it had). */
  loras: z
    .array(z.strictObject({ name: z.string().min(1), strength: z.number().optional() }))
    .max(16)
    .optional(),
  /** References: frames of the gallery or uploaded pictures, in order, replacing the panel's. */
  refs: z
    .array(z.union([FrameIdSchema, AssetIdSchema]))
    .max(32)
    .optional(),
  /** The base of an edit: a frame or a picture that stands first among the references with edit mode on. */
  init: z.union([FrameIdSchema, AssetIdSchema]).optional(),
  transparent: z.boolean().optional(),
  /** Put a frame's whole request into the panel (what «Застосувати параметри» does); the other fields then replace its values. */
  from: FrameIdSchema.optional(),
  /** Make the panel «Деталізувати» a frame: the frame is the base and the model's detail profile is chosen. */
  refine: FrameIdSchema.optional(),
});
/** The fields `window fill` puts into the panel. */
export type UiFill = z.infer<typeof UiFillSchema>;

/** What `window show` opens, each through the SPA's own door; all optional and combined in one call. */
export const UiShowSchema = z.strictObject({
  workspace: WorkspaceIdSchema.optional(),
  project: ProjectIdSchema.optional(),
  collection: CollectionIdSchema.optional(),
  /** The board of the workspace (the open one, or `workspace`), centred on a frame or a section (a project's id) when `at` names one. */
  board: z.strictObject({ at: z.union([FrameIdSchema, ProjectIdSchema]).optional() }).optional(),
  /** The frame the viewer opens on. */
  frame: FrameIdSchema.optional(),
  /** The gallery's selection (its own, highlighted); the gallery scrolls to the first. */
  select: z.array(FrameIdSchema).max(500).optional(),
  /** Two frames to compare in the viewer. */
  compare: z.tuple([FrameIdSchema, FrameIdSchema]).optional(),
  /** A settings section to open (`local-models`, `cloud`, `engine`, …); the old catalog ids (`models`, `loras`, `llm`, `helpers`) open «Локальні моделі» at that type. */
  settings: z.string().min(1).max(64).optional(),
  /** A catalog: «Локальні моделі» at the type of the image models, the LoRAs, the assistant's models or a helper kind. */
  catalog: z.enum(UI_CATALOGS).optional(),
});
/** What `window show` opens. */
export type UiShow = z.infer<typeof UiShowSchema>;

/** The languages a device's look picks from: `system` follows the device's own list. */
export const LOOK_LANGUAGES = ['system', 'uk', 'en'] as const;

/** The themes a device's look picks from: `system` follows the device's own setting. */
export const LOOK_THEMES = ['system', 'dark', 'light'] as const;

/** The look of one device: its language and its theme, each a pick or «as the system». Each device keeps its own. */
export const LookSchema = z.strictObject({
  language: z.enum(LOOK_LANGUAGES),
  theme: z.enum(LOOK_THEMES),
});
/** The look of one device. */
export type Look = z.infer<typeof LookSchema>;

/** What an agent asks the open window to do. */
export const UiCommandSchema = z.discriminatedUnion('kind', [
  /** The window's state: what is on screen. */
  z.strictObject({ kind: z.literal('state') }),
  z.strictObject({ kind: z.literal('show'), show: UiShowSchema }),
  z.strictObject({ kind: z.literal('fill'), fill: UiFillSchema }),
  /** The action history's rows. */
  z.strictObject({ kind: z.literal('history') }),
  z.strictObject({ kind: z.literal('undo') }),
  z.strictObject({ kind: z.literal('redo') }),
  /** Walk the history to a row (`history` lists the ids); `null` goes back before the first row. */
  z.strictObject({ kind: z.literal('back'), row: z.string().min(1).max(64).nullable() }),
  /** The shell raises its window. */
  z.strictObject({ kind: z.literal('raise') }),
  /** What the window's ✕ does. */
  z.strictObject({ kind: z.literal('close') }),
  /** The page reloads itself. */
  z.strictObject({ kind: z.literal('reload') }),
  /** Sets the window's look as if picked there (each field given replaces its own); the answer tells the look in force. */
  z.strictObject({ kind: z.literal('look'), look: LookSchema.partial() }),
]);
/** What an agent asks the open window to do. */
export type UiCommand = z.infer<typeof UiCommandSchema>;

/** Input of `ui.command`. */
export const UiCommandInputSchema = z.strictObject({ command: UiCommandSchema });
/** Input of `ui.command`. */
export type UiCommandInput = z.infer<typeof UiCommandInputSchema>;

/** The answer of a window, or of the studio when none answered: `done`, else `reason`; `result` is the state or the rows. */
export const UiResultSchema = z.strictObject({
  done: z.boolean(),
  reason: z.enum(UI_REASONS).optional(),
  result: z.record(z.string(), z.unknown()).optional(),
});
/** The answer to `ui.command`. */
export type UiResult = z.infer<typeof UiResultSchema>;

/** Input of `ui.reply`: a window's answer to the command `id` of a `ui.command` event. */
export const UiReplyInputSchema = z.strictObject({
  id: z.string().min(1).max(64),
  ...UiResultSchema.shape,
});
/** Input of `ui.reply`. */
export type UiReplyInput = z.infer<typeof UiReplyInputSchema>;

/** Output of `ui.reply`: whether a caller still waited for it (the first window to answer wins). */
export const UiReplyResultSchema = z.strictObject({ accepted: z.boolean() });

/** Data of the `ui.command` event: the command to act on and the id the reply names. */
export const UiCommandEventSchema = z.strictObject({
  id: z.string().min(1).max(64),
  command: UiCommandSchema,
});
/** Data of a `ui.command` event. */
export type UiCommandEvent = z.infer<typeof UiCommandEventSchema>;

/** One line of the front's log. */
export const UiLogLineSchema = z.strictObject({
  level: z.enum(['error', 'warn']),
  /** Where it came from: `console`, `onerror` or `rejection`. */
  source: z.enum(['console', 'onerror', 'rejection']),
  text: z.string().max(UI_LOG_LINE_MAX),
});
/** One line of the front's log. */
export type UiLogLine = z.infer<typeof UiLogLineSchema>;

/** Input of `ui.log`: a batch of the front's lines (`logs/web.log`). */
export const UiLogInputSchema = z.strictObject({
  lines: z.array(UiLogLineSchema).min(1).max(UI_LOG_LINES_PER_MINUTE),
});
/** Input of `ui.log`. */
export type UiLogInput = z.infer<typeof UiLogInputSchema>;

/** Output of `ui.log`. */
export const UiLogResultSchema = z.strictObject({ written: z.int().nonnegative() });

/** Output of `ui.log`. */
export type UiLogResult = z.infer<typeof UiLogResultSchema>;
