import { common } from '../../common.ts';

import type { cSettingsPrompts as ukSibling } from '../../../uk/web/widgets/c-settings-prompts.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/widgets/c-settings-prompts`. */
export const cSettingsPrompts = {
  title: 'Prompt profile',
  standardName: 'Standard',
  standardLocked: 'The Standard profile is never renamed or deleted',
  workspaces: 'Workspaces',
  nowOn: (profile: string): string => `now: ${profile}`,
  usedBy: (names: string): string => `Used by: ${names}`,
  usedByMore: (names: string, rest: number): string => `Used by: ${names} and ${String(rest)} more`,
  nobody: 'Nobody uses this profile',
  acts: {
    new: 'New profile',
    rename: 'Rename',
    copy: 'Duplicate',
    delete: 'Delete',
  },
  nameField: 'Profile name',
  deleteDialog: {
    title: (name: string): string => `Delete the profile “${name}”?`,
    moves: (standard: string): string => `Its workspaces move to “${standard}”.`,
  },
  modes: {
    label: common.mode,
    create: 'New prompt',
    edit: common.edit,
    describe: 'Frame description',
  },
  says: {
    create: 'The assistant writes a prompt from your idea.',
    edit: 'The assistant rewrites your prompt by your idea.',
    describe: 'The assistant describes the frame as a prompt that you then edit.',
    areaAssistant:
      'The assistant looks at the frame and the area and writes the prompt for the model by this instruction.',
    areaReady: 'This text goes to the model when the area has no prompt of yours and no idea.',
  },
  noAssistant: 'No assistant is set up.',
  route: {
    title: 'The assistant writes the prompt',
    description: 'Without the assistant the ready prompt goes',
  },
  pictures: {
    title: 'Show the assistant the images',
    description: 'The base, references and style go along with the idea',
  },
  text: 'Text',
  reset: 'Reset to default',
  added: 'The studio adds only the technical part itself: the model, LoRA and the reply format.',
  resetDone: 'Text reset',
  notSaved: 'Not saved: try again',
  textChanged: (mode: string): string => `Text “${mode}” changed`,
  routeSwitched: (kind: string, on: boolean): string =>
    `Prompts “${kind}”: the assistant writes the prompt: ${on ? 'on' : 'off'}`,
  picturesSwitched: (on: boolean): string =>
    `Sending images to the assistant: ${on ? 'on' : 'off'}`,
  profileMade: (name: string): string => `Profile “${name}” created`,
  profileRenamed: (name: string): string => `Profile renamed to “${name}”`,
  profileDeleted: (name: string): string => `Profile “${name}” deleted`,
  moved: (who: string, profile: string): string => `“${who}” now uses the profile “${profile}”`,
} satisfies Words<typeof ukSibling>;
