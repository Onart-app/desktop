import { KnobValuesSchema } from '@onart/contracts';
import { z } from 'zod';

import {
  profileCopyCommand,
  profileListCommand,
  profileRenameCommand,
  profileSetCommand,
} from '../../profile-commands.ts';
import { checkFields } from '../schemas.ts';
import { defineTool, onStudio } from '../tool-context.ts';

import type { CliOutcome } from '../../studio-call.ts';
import type { FieldRow } from '../schemas.ts';
import type { ToolContext } from '../tool-context.ts';

const ACTIONS = ['list', 'copy', 'set', 'rename'] as const;

/** The fields each action takes (a field outside its row is refused). */
const PROFILES_FIELDS: Readonly<Record<(typeof ACTIONS)[number], FieldRow>> = {
  list: { optional: ['model'] },
  copy: { required: ['name'], optional: ['model'] },
  set: {
    required: ['name'],
    optional: ['model', 'size', 'steps', 'cfg', 'cfgNegative', 'sampler', 'scheduler', 'params'],
  },
  rename: { required: ['name', 'newName'], optional: ['model'] },
};

const ProfilesInput = z.strictObject({
  action: z
    .enum(ACTIONS)
    .optional()
    .describe(
      "list (default): the model's profiles as the user's profile menu shows them, built-in then his own, each with key, name, own and values. copy: save a profile (built-in or own) as a new own profile named after the original with the studio's copy suffix added (then numbered); applied nowhere. set: change values of one of his own profiles; a built-in one is refused (copy it first). rename: give one of his own profiles a new name. Deleting a profile is the user's.",
    ),
  model: z
    .string()
    .optional()
    .describe("The model id (models lists them); the studio's default model without it."),
  name: z
    .string()
    .optional()
    .describe('With copy, set or rename: the profile (its name; a built-in one by name or key).'),
  newName: z.string().optional().describe('With rename: the new name, at most 24 characters.'),
  size: z.int().positive().optional().describe('With set: Size, the long side in px.'),
  steps: z.int().positive().optional().describe('With set: steps.'),
  cfg: z.number().optional().describe('With set: cfg without a negative prompt.'),
  cfgNegative: z.number().optional().describe('With set: cfg while a negative prompt is on.'),
  sampler: z.string().optional().describe('With set: a sampler the model lists.'),
  scheduler: z.string().optional().describe('With set: a scheduler the model lists.'),
  params: KnobValuesSchema.optional().describe(
    "With set: the model's own knobs by name (models lists them), merged by name into the profile's.",
  ),
});

/** `profiles`: `onart profile list | copy | set | rename`. */
export async function runProfiles(
  input: z.infer<typeof ProfilesInput>,
  tool: ToolContext,
): Promise<CliOutcome> {
  const action = input.action ?? 'list';
  const refused = checkFields('profiles', action, input, PROFILES_FIELDS);
  if (refused !== undefined) {
    return refused;
  }
  const name = input.name ?? '';
  switch (action) {
    case 'list':
      return onStudio(tool, (ctx) => profileListCommand(ctx, input));
    case 'copy':
      return onStudio(tool, (ctx) => profileCopyCommand(ctx, name, input));
    case 'set':
      return onStudio(tool, (ctx) => profileSetCommand(ctx, name, input));
    case 'rename':
      return onStudio(tool, (ctx) => profileRenameCommand(ctx, name, input.newName ?? '', input));
  }
}

/** The `profiles` tool. */
export const profilesTool = defineTool({
  name: 'profiles',
  title: 'Onart profiles',
  description:
    "List the quality profiles of a model as the user's profile menu shows them (built-in ones with the model's own numbers, then his own), copy one as a new own profile, change values of one of his own (steps, cfg, Size, sampler, scheduler, the model's own knobs), or rename one. A built-in profile is changed on a copy; deleting a profile is the user's. Use a profile in a generate with `profile`.",
  input: ProfilesInput,
  annotations: {
    title: 'Onart profiles',
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  run: runProfiles,
});
