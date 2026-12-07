import {
  ENGINE_POSTPROCESS_KINDS,
  MemoryRoleSchema,
  ModelIdSchema,
  PROMPT_TEXT_KEYS,
  PROMPT_TEXT_MAX,
} from '@onart/contracts';
import { z } from 'zod';

import { environmentCommand, hardwareCommand, statusCommand } from '../../commands.ts';
import { freeCommand, queueHoldCommand, startEngineCommand } from '../../manage-commands.ts';
import { loadCommand, memoryCommand, unloadCommand } from '../../memory-commands.ts';
import { PROFILE_ACTIONS, profilesCommand } from '../../prompt-profiles.ts';
import { promptsCommand } from '../../prompts-commands.ts';
import { skillCommand } from '../../skill-command.ts';
import { procedureReference } from '../../skill-reference.ts';
import { checkFields, toolWait, WAIT_SECONDS, waitTimeoutField } from '../schemas.ts';
import { defineTool, onStudio } from '../tool-context.ts';

import type { CliOutcome } from '../../studio-call.ts';
import type { FieldRow } from '../schemas.ts';
import type { ToolContext } from '../tool-context.ts';

const ACTIONS = [
  'status',
  'hardware',
  'environment',
  'memory',
  'pause',
  'resume',
  'free',
  'start_engine',
  'load',
  'unload',
  'prompts',
  'skill',
] as const;

/** The fields each action takes (a field outside its row is refused). */
export const STUDIO_FIELDS: Readonly<Record<(typeof ACTIONS)[number], FieldRow>> = {
  status: {},
  hardware: { optional: ['refresh'] },
  environment: { optional: ['update', 'engine'] },
  memory: { optional: ['model', 'all'] },
  pause: {},
  resume: {},
  free: { optional: ['stop'] },
  start_engine: {},
  load: {
    optional: ['model', 'role', 'llm', 'postprocess', 'all', 'to', 'wait', 'wait_timeout_s'],
  },
  unload: { optional: ['model', 'llm', 'all', 'to', 'wait', 'wait_timeout_s'] },
  skill: {},
  prompts: {
    optional: [
      'mode',
      'text',
      'reset',
      'workspace',
      'profile',
      'use',
      'route',
      'profiles',
      'name',
      'from',
    ],
  },
};

/** The key of one text of a profile: an assistant mode or an area kind's ready text. */
const PromptTextKeySchema = z.enum(PROMPT_TEXT_KEYS);

const StudioInput = z.strictObject({
  action: z
    .enum(ACTIONS)
    .optional()
    .describe(
      'status (default): is the studio up, the GPU, the queue and the models in VRAM. hardware: what this PC runs locally (the torch build, the tier none / small / good, how each local model fits); read it before a local install or a model download. environment: where the install of the engine stands (what differs from the pin: which, to), what an update moved (updated), and for a failed install its kind and the way out; with update it starts the update. memory: the parts in memory with their place and state. pause: stop the running frame (it waits first, no error), hold helper calls (they wait, none fails) and stop loads at their next part, and hold the queue; no model is unloaded. resume: release it, the held calls and the frame run again; a load taken off needs load again. free: unload the engine models from VRAM. start_engine: start the engine process with no job (loads no model). load / unload: put a model into VRAM (or RAM) or take it out. skill: the guide for agents (workflow, rules) of this studio and the list of its API procedures, always current. prompts: the texts the assistant (prompt helper) and the image model are told, per prompt profile (profile; or the one workspace uses; else standard); with mode and text sets one, with mode and reset brings the shipped text back, with route sets which area kinds the assistant writes the prompt of, with use and workspace has that workspace use a profile, with profiles (list, new, rename, copy, delete) and name or profile manages the profiles.',
    ),
  stop: z.boolean().optional().describe('With free: also stop the engine process.'),
  update: z
    .boolean()
    .optional()
    .describe(
      'With environment: bring the engine to what the app pins (ComfyUI, its packages, the GGUF pack): the pinned engine is built beside the one in use and put in use when it passes its checks; refused while a job runs. The answer is installing; read environment again to follow it.',
    ),
  engine: z
    .enum(['comfy', 'llama'])
    .optional()
    .describe(
      'With environment and update: which engine; llama is llama.cpp (the helper’s llama-server): its pinned build is downloaded when none is there, else an older one is replaced (the helper is stopped for the switch; refused while a job or a call runs). Default comfy.',
    ),
  refresh: z
    .boolean()
    .optional()
    .describe(
      'With hardware: read the PC again (a second or two) instead of answering the last read.',
    ),
  model: ModelIdSchema.optional().describe(
    'memory: only this model. load: its parts. unload: this model out of memory.',
  ),
  role: MemoryRoleSchema.optional().describe(
    'load with model: one part only, by its role (memory with model lists the roles of its parts).',
  ),
  llm: z.boolean().optional().describe('load or unload: the helper LLM.'),
  postprocess: z
    .enum(ENGINE_POSTPROCESS_KINDS)
    .optional()
    .describe('load: the parts of a post-processing procedure (upscale-2048, cutout).'),
  all: z
    .boolean()
    .optional()
    .describe(
      'memory: the parts of every installed model, chosen or not (reads only). load: every chosen part not in memory. unload: every engine part and the LLM.',
    ),
  to: z
    .enum(['vram', 'ram', 'auto'])
    .optional()
    .describe(
      'load: by default each part goes where it is meant to (its `where` in memory: auto, vram or ram, independent of the auto-load switch; ' +
        'a fixed place that does not hold the part is refused, never split); ' +
        'auto, vram or ram is a one-off that stores nothing; a part already held is moved there. ' +
        'unload: ram moves the parts to RAM (the same as load to ram); leave it out to unload them.',
    ),
  wait: z
    .boolean()
    .optional()
    .describe(
      'load or unload: true returns when every started part has landed (loaded; out of memory for an unload, in RAM with to ram) or failed. false (default): return the act at once; while a job runs, started names the parts taken (they read waiting and land after the job).',
    ),
  mode: PromptTextKeySchema.optional().describe(
    "prompts: the assistant mode (create, edit, describe, area: a request that changes a base, remove: what fills a removed object's area, detail: the crop of one detail area; areaRemove, areaFix, areaDetail: the image model's ready text of each area kind); leave it out to read all nine.",
  ),
  text: z
    .string()
    .max(PROMPT_TEXT_MAX)
    .optional()
    .describe(
      "prompts with mode: the mode's new text, live at once. The studio adds the role, the input and answer formats, the model's rules and the LoRA and negative rules itself. The text is the user's: set it only when your brief says so.",
    ),
  reset: z
    .boolean()
    .optional()
    .describe("prompts with mode: bring the shipped text back (instead of 'text')."),
  workspace: z
    .string()
    .optional()
    .describe(
      "prompts: a workspace's name whose profile is read or set (with use, the workspace that takes the profile); leave it out for standard.",
    ),
  profile: z
    .string()
    .optional()
    .describe(
      'prompts: the profile (name or id) whose texts are read or set; with profiles rename, copy, delete: the one acted on.',
    ),
  use: z
    .string()
    .optional()
    .describe(
      'prompts with workspace: the profile (name or id) the workspace uses from now on; standard puts it back.',
    ),
  route: z
    .array(z.string())
    .optional()
    .describe(
      "prompts: switches of the profile, each '<kind>=on|off' (kind remove, fix or detail): whether the assistant writes that area kind's prompt when the area has no text and no brief. A text typed for the area always goes as it is.",
    ),
  profiles: z
    .enum(PROFILE_ACTIONS)
    .optional()
    .describe(
      'prompts: manage the profiles: list; new (name, optional from); rename (profile, name); copy (profile, optional name); delete (profile: its workspaces go to standard). Standard is never renamed or deleted.',
    ),
  name: z
    .string()
    .optional()
    .describe('prompts with profiles new, rename or copy: the profile’s name.'),
  from: z
    .string()
    .optional()
    .describe(
      'prompts with profiles new: start from a copy of this profile (name or id), not the shipped texts.',
    ),
  wait_timeout_s: waitTimeoutField(
    WAIT_SECONDS,
    'the call fails with WAIT_TIMED_OUT and the act goes on: read the parts with studio memory',
  ),
});

/** The wait of a load or an unload: none unless `wait` is true. */
const waitOf = (input: z.infer<typeof StudioInput>, tool: ToolContext) =>
  input.wait === true ? toolWait(input.wait_timeout_s, tool.io) : undefined;

/** What one action does with the checked input. */
type Runner = (input: z.infer<typeof StudioInput>, tool: ToolContext) => Promise<CliOutcome>;

/** The command each action runs: the `onart` function of the same name, over the studio. */
const RUNNERS: Readonly<Record<(typeof ACTIONS)[number], Runner>> = {
  status: (_input, tool) => onStudio(tool, statusCommand),
  hardware: (input, tool) =>
    onStudio(tool, (ctx) => hardwareCommand(ctx, { refresh: input.refresh })),
  environment: (input, tool) =>
    onStudio(tool, (ctx) =>
      environmentCommand(ctx, { update: input.update === true ? (input.engine ?? true) : false }),
    ),
  memory: (input, tool) =>
    onStudio(tool, (ctx) => memoryCommand(ctx, { model: input.model, installed: input.all })),
  pause: (_input, tool) => onStudio(tool, (ctx) => queueHoldCommand(ctx, 'pause')),
  resume: (_input, tool) => onStudio(tool, (ctx) => queueHoldCommand(ctx, 'resume')),
  free: (input, tool) => onStudio(tool, (ctx) => freeCommand(ctx, input.stop === true)),
  start_engine: (_input, tool) => onStudio(tool, startEngineCommand),
  load: (input, tool) =>
    onStudio(tool, (ctx) =>
      loadCommand(
        ctx,
        {
          model: input.model,
          role: input.role,
          llm: input.llm,
          postprocess: input.postprocess,
          chosen: input.all,
          to: input.to,
        },
        waitOf(input, tool),
      ),
    ),
  skill: (_input, tool) => onStudio(tool, (ctx) => skillCommand(ctx, procedureReference())),
  prompts: (input, tool) =>
    onStudio(tool, (ctx) =>
      input.profiles === undefined
        ? promptsCommand(ctx, {
            mode: input.mode,
            text: input.text,
            reset: input.reset,
            workspace: input.workspace,
            profile: input.profile,
            use: input.use,
            route: input.route,
          })
        : profilesCommand(ctx, {
            action: input.profiles,
            profile: input.profile,
            name: input.name,
            from: input.from,
          }),
    ),
  unload: (input, tool) =>
    onStudio(tool, (ctx) =>
      unloadCommand(
        ctx,
        { model: input.model, llm: input.llm, all: input.all, to: input.to },
        waitOf(input, tool),
      ),
    ),
};

/** `studio`: `onart status`, `onart hardware`, `onart environment`, `onart memory`, `onart pause | resume`, `onart free [--stop]`, `onart start-engine`, `onart load`, `onart unload`, `onart skill`, `onart prompts`. */
export async function runStudio(
  input: z.infer<typeof StudioInput>,
  tool: ToolContext,
): Promise<CliOutcome> {
  const action = input.action ?? 'status';
  const refused = checkFields('studio', action, input, STUDIO_FIELDS);
  if (refused !== undefined) {
    return refused;
  }
  if ((action === 'load' || action === 'unload') && input.wait === true) {
    // A wait can last minutes: the first message starts the heartbeat that keeps the client's call alive.
    tool.progress?.report('waiting for the parts to land');
  }
  return RUNNERS[action](input, tool);
}

/** The `studio` tool. */
export const studioTool = defineTool({
  name: 'studio',
  title: 'Onart studio',
  description:
    'Is the Onart studio up, what is queued and which models are in memory (status, memory); what this PC runs locally (hardware); where the install of the engine stands (environment); pause or resume the queue; free the engine models (free); load a model into VRAM or RAM and unload it (load, unload; wait: true returns when the parts have landed); the texts the assistant is told (prompts); the guide for agents (skill). Pause, resume, free, load, unload and the engine update (environment with update) only when the user asked or your brief allows it: the GPU is shared with him. A part in use is refused.',
  input: StudioInput,
  annotations: {
    title: 'Onart studio',
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  run: runStudio,
});
