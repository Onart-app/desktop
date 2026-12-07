import { count } from '../../../plural.ts';
import { common } from '../../common.ts';
import { workspace } from '../entities/workspace.ts';
import { compose } from '../features/compose.ts';

import type { cParamsPanel as ukSibling } from '../../../uk/web/widgets/c-params-panel.ts';
import type { Words } from '../../../words.ts';

const sampler = 'Sampler';
const scheduler = 'Scheduler';
const details = 'Details';
const profileName = 'Profile name';
const rename = 'Rename';
const prompt = 'Prompt';
const style = 'Style';
const negative = 'Negative';

/** The English words of `web/widgets/c-params-panel`. */
export const cParamsPanel = {
  title: 'Parameters',
  modelsFailed: 'Could not load the models',
  chooseCollection: 'Choose a collection',
  filesDownloading: (percent: string): string => `Model files are downloading: ${percent}`,
  sampler,
  scheduler,
  count: 'Count',
  fewer: 'Fewer frames',
  more: 'More frames',
  editOneFrame: 'An edit makes one frame',
  width: 'Width',
  height: 'Height',
  unlockRatio: 'Unlock the proportions',
  lockRatio: 'Lock the proportions',
  noSeedYet: 'No seed yet',
  makeRandom: 'Make it random',
  fixSeed: 'Fix the seed',
  random: 'random',
  byModel: 'by model',
  asModel: (value: string): string => `As in the model: ${value}`,
  addTo: (label: string): string => `Add: ${label}`,
  findLora: 'Find LoRA',
  loraVerdict: { incompatible: 'does not fit', unknown: 'not checked' },
  loraStrength: (value: string): string => `Strength ${value}: wheel or click`,
  findLlm: 'Find LLM',
  modelAndAssistant: 'Model and assistant',
  modelFilter: { label: 'Model source', all: common.all, pc: 'This PC', servers: 'Servers' },
  modelSearch: 'Find a model in the list',
  noHelper: workspace.look.noIcons,
  details,
  departed: (list: string): string => `Changed: ${list}`,
  negative,
  negativeDead: 'At CFG 1 the negative has no effect',
  negativeOff: 'Turn the negative off',
  negativeOn: 'Turn the negative on',
  negativePlaceholder: 'What to leave out',
  prompt,
  whatToChange: 'What to change',
  detailAreas: (n: number): string =>
    `${common.detail}: ${String(n)} ${count('en', n, { one: 'area', other: 'areas' })}`,
  detailAuto: common.auto,
  detailAutoHint: (small: string, plain: string, side: string): string =>
    `${common.auto}: ${small} for an area whose short side is under ${side}, otherwise ${plain}`,
  removeAreas: (n: number): string =>
    `${common.areaKinds.remove}: ${String(n)} ${count('en', n, { one: 'area', other: 'areas' })}`,
  styleChip: (name: string): string => `Style “${name}”`,
  clearTransparency: 'Remove transparency',
  makeTransparent: 'Make the background transparent',
  pastePrompt: 'Paste the frame’s prompt',
  promptPlaceholder: 'Describe the frame',
  refs: {
    title: 'References',
    add: 'Add a reference',
    addZone: 'Add to references',
    overLimit: 'Over the model’s limit',
    remove: 'Remove',
  },
  helper: {
    waitsGpu: 'The assistant is waiting for the GPU',
    writes: 'The assistant is writing the prompt',
    reads: 'The assistant is reading the frame',
    doLabel: (arg: { create: boolean; negative: boolean; departed: string }): string =>
      `${arg.create ? 'Write' : 'Fix'} the prompt${arg.negative ? ' and negative' : ''}${arg.departed === '' ? '' : ` (changed: ${arg.departed})`}`,
    corrected: 'Prompt from the assistant',
    unavailable: 'The prompt assistant is unavailable',
    negativeSame: 'Negative unchanged.',
    negativeTail: (parts: string): string => `Negative: ${parts}.`,
  },
  profile: {
    custom: 'Custom',
    builtin: 'Built-in',
    mine: 'Mine',
    name: profileName,
    saveChanges: 'Save changes',
    save: 'Save profile',
    menu: 'Profiles',
    loraRecommended: 'Recommended LoRA settings',
    actions: 'Profile actions',
    rename,
  },
  presets: {
    label: { prompt: 'Saved prompts', negative: 'Negative sets' },
    noun: { prompt: 'prompt', negative: compose.field.negative, style: compose.field.style },
    toastNoun: { prompt, negative: 'Negative', style },
    fallback: { prompt, negative, style },
    styles: style,
    sessionSave: 'Cannot be saved in a session',
    save: (noun: string): string => `Save ${noun}`,
    saveInProject: (noun: string): string => `Save ${noun} in the collection`,
    savedAlready: (name: string): string => `Already saved: “${name}”`,
    restore: 'Restore built-in',
    restoreHint: 'Restores the built-in negatives to their original state',
    chooseStyle: 'Choose style',
    insertInto: (noun: string): string => `Insert into ${noun}`,
    replaceNoun: (noun: string): string => `Replace ${noun}`,
    saveHere: 'Save here',
    rename,
    duplicate: (name: string): string => `That text is already saved: “${name}”`,
    saved: (arg: { noun: string; name: string }): string => `${arg.noun} saved: “${arg.name}”`,
    renamed: (arg: { noun: string; name: string }): string => `${arg.noun} renamed: “${arg.name}”`,
    updated: (arg: { noun: string; name: string }): string => `${arg.noun} updated: “${arg.name}”`,
    deleted: (arg: { noun: string; name: string }): string => `${arg.noun} deleted: “${arg.name}”`,
    notRestored: (name: string): string => `Not restored: that text is already saved as “${name}”`,
    builtinRestored: (n: number): string => `Built-in sets restored: ${String(n)}`,
    builtinKept: 'A built-in set keeps its text',
    notRenamed: workspace.acts.renameFailed,
    notDeleted: workspace.delete.failed,
    notBuiltinRestored: 'Not restored',
  },
} satisfies Words<typeof ukSibling>;
