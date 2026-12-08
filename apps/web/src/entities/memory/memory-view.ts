import { canUnload, partLoadType } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import { formatPercent } from '../../shared/lib/index.ts';
import { fixedRefusalOf } from './memory-fit.ts';
import { clockOf, failedWord } from './memory-rows.ts';
import { shownName } from './row-names.ts';
import { isOut, placeNow, unloadReason } from './row-place.ts';

import type { LoadType, MemoryPart, MemoryPartKey, ModelMemory } from '@onart/contracts';

/** The memory pill's word: its tone and its text. */
export interface PillWord {
  text: string;
  tone: 'plain' | 'tertiary' | 'busy' | 'danger';
}

/** The engine install's line for the pill and whether an install runs now (the environment's state says it, not the words). */
export interface InstallNote {
  text: string;
  busy: boolean;
}

/**
 * The memory pill's word (no «з»): the install's words first (`install`, from the environment: «Рушій не встановлено»,
 * «Встановлення 4 з 10»; `busy` says an install runs, which is what makes the tone, never the words), a failure (until the next act), a load running, a lack of room, the chosen model's name when all its
 * parts are held, «Частково» when some of its own parts are, a held model that is not the chosen one by its own name, «Асистент»
 * when the assistant is among what else is held, «Обробка» when a tool is, and «Не завантажено» only when nothing of ours is in memory (it shows where the model is now). Null
 * while the status is not read.
 */
export function pillWord(
  memory: ModelMemory | undefined,
  install: InstallNote | null = null,
): PillWord | null {
  if (install !== null) {
    return { text: install.text, tone: install.busy ? 'busy' : 'plain' };
  }
  return memory === undefined ? null : (troubleWord(memory) ?? heldWord(memory));
}

/**
 * The word of the first failed part among `keys` (the row's own, `failedWord`), or null when none of them failed: a job that
 * waits for a model whose load failed says what the memory window's row says (one state, one word).
 */
export function failedWordOf(
  memory: ModelMemory | undefined,
  keys: readonly MemoryPartKey[] | undefined,
): string | null {
  const failed = memory?.parts.find((part) => part.state === 'failed' && keys?.includes(part.key));
  return failed === undefined ? null : failedWord(failed.role);
}

const words = () => w().web.entities.memory;

/** A part of an image model (its weights, encoder, VAE …): the engine names the model it belongs to; a helper's or the assistant's part names none. */
const isModelPart = (part: MemoryPart): boolean => part.models.length > 0;

/** A part is in memory (a part the engine holds that no load of ours put there is not ours). */
const isHeld = (part: MemoryPart): boolean => part.state === 'loaded';

/** The words of a failure, a load running and a lack of room, in that order; null when none stands. */
function troubleWord(memory: ModelMemory): PillWord | null {
  if (memory.parts.some((part) => part.state === 'failed')) {
    return { text: words().view.loadFailed, tone: 'danger' };
  }
  if (memory.parts.some((part) => part.state === 'loading' || part.state === 'waiting')) {
    return { text: words().view.loading, tone: 'busy' };
  }
  const refused = memory.parts.filter(
    (part) => part.chosen && part.state === 'absent' && part.room !== undefined,
  );
  if (refused.length === 0) {
    return null;
  }
  // the word names the memory that is short: a fixed place's own sentence first, else RAM when every refusal says so, else the card's
  const fixed = refused.map((part) => fixedRefusalOf(part.room)).find((word) => word !== null);
  const text =
    fixed ??
    (refused.every((part) => part.room?.note === 'no-ram') ? words().noRam : words().noRoom);
  return { text, tone: 'plain' };
}

/** What is in memory, by the pill's words: the chosen model, «Частково», a held model that is not the chosen one, «Асистент», «Обробка», or nothing of ours. */
function heldWord(memory: ModelMemory): PillWord {
  const others = memory.parts.filter((part) => part.chosen && part.role !== 'llm');
  // the chosen model is its diffusion part with the encoder and the VAE that name it: the tools of «Обробка» are not part of it
  const whole = others.find(
    (part) => part.role === 'diffusion' && [part, ...modelMembers(others, part)].every(isHeld),
  );
  if (whole !== undefined) {
    return { text: shownName(whole), tone: 'plain' };
  }
  // «Частково» is the chosen model's own parts (diffusion, encoder, VAE): a held upscaler or cut-out says nothing of it
  const own = others.filter(isModelPart);
  if (own.some(isHeld)) {
    return { text: words().view.partial, tone: 'plain' };
  }
  // a model of ours that is held but is not the chosen one (the panel moved on, or an agent loaded it): its own name when all its
  // parts are held, «Частково» when only some are, never a file name; the pill keeps «Не завантажено» for nothing of ours
  const held = memory.parts.filter((part) => isHeld(part) && !part.untracked);
  const strangerParts = memory.parts.filter(
    (part) => !part.chosen && !part.untracked && isModelPart(part),
  );
  const strangerWhole = strangerParts.find(
    (part) =>
      part.role === 'diffusion' && [part, ...modelMembers(strangerParts, part)].every(isHeld),
  );
  if (strangerWhole !== undefined) {
    return { text: shownName(strangerWhole), tone: 'plain' };
  }
  if (strangerParts.some(isHeld)) {
    return { text: words().view.partial, tone: 'plain' };
  }
  if (held.length === 0) {
    return { text: words().view.notLoaded, tone: 'tertiary' };
  }
  // what is held is named by what it is, never «Частково» (the chosen model's own parts): the helper first, then the tools,
  // else the first held part
  const isTool = (part: MemoryPart): boolean => part.role !== 'llm' && !isModelPart(part);
  const text = held.some((part) => part.role === 'llm')
    ? w().common.assistant
    : held.some(isTool)
      ? words().view.processing
      : (held[0]?.name ?? words().view.notLoaded);
  return { text, tone: 'plain' };
}

/** The other parts of a chosen diffusion part's model (its encoder, its VAE …): the parts that name one of its models. */
function modelMembers(parts: readonly MemoryPart[], diffusion: MemoryPart): MemoryPart[] {
  return parts.filter(
    (other) =>
      other.key !== diffusion.key && other.models.some((model) => diffusion.models.includes(model)),
  );
}

/**
 * One group of the window: its type (the one whose «Авто» / «Вручну» chip the head carries), its head's
 * name and the parts it lists, in their order.
 */
export interface PartGroup {
  id: string;
  type: LoadType;
  title: string;
  parts: MemoryPart[];
}

/** The next step an idle timer will make on a part at rest: to RAM for a part in VRAM, out of memory for one already in RAM. */
function nextIdleStep(part: MemoryPart): { at: string; say: (clock: string) => string } | null {
  if (part.state !== 'loaded' || part.use !== null || part.idle === undefined) {
    return null;
  }
  if (part.place !== 'ram' && part.idle.toRamAt !== null) {
    return { at: part.idle.toRamAt, say: words().view.idleRam };
  }
  return part.idle.outAt === null ? null : { at: part.idle.outAt, say: words().view.idleOut };
}

/**
 * The idle countdown of a part, a line of its row's tooltip: the step an armed idle timer will make on it at rest, «піде у RAM о
 * 14:52» for a part in VRAM, «піде з памʼяті о 15:22» for one already in RAM. Null when the part has no timer armed.
 */
export function idleNoteOf(part: MemoryPart): string | null {
  const next = nextIdleStep(part);
  return next === null ? null : next.say(clockOf(next.at));
}

/** The three types of the «Автоматично завантажувати» switches with their names, in the window's order. */
const typeGroups = (): readonly { type: LoadType; title: string }[] => [
  { type: 'diffusion', title: w().common.sectionImageModels },
  { type: 'llm', title: w().common.sectionAssistant },
  { type: 'aux', title: words().view.extraModels },
];

/**
 * The window's groups: «Моделі зображень», «Асистент» and «Додаткові моделі» (encoders, VAEs, the upscaler, the
 * cut-out), the types of the switches (a part's `loadType`), each with its parts, the chosen ones first and a held part no chosen model
 * names after them. A type the studio tracks no part of is not listed; the language models' group is (see `isBareHelper`).
 */
export function groupsOf(memory: ModelMemory): PartGroup[] {
  const groups: PartGroup[] = [];
  for (const { type, title } of typeGroups()) {
    const own = memory.parts.filter((part) => !part.untracked && partLoadType(part) === type);
    // the helper's part is made with the studio and stays, so its group (and the mode chip in its head) is listed even
    // before a helper is chosen; that placeholder is no row (no name, no weight)
    const shown = own.filter((part) => !isBareHelper(part));
    const parts = [...shown.filter((part) => part.chosen), ...shown.filter((part) => !part.chosen)];
    if (own.length > 0) {
      groups.push({ id: type, type, title, parts });
    }
  }
  return groups;
}

/**
 * The helper's part before any helper model is chosen: the studio makes it from the start with its bare id for a name, no weight and
 * nothing in memory. It carries its group's head, so the group stays; it is not a row to read.
 */
function isBareHelper(part: MemoryPart): boolean {
  return (
    part.role === 'llm' &&
    part.name === part.key &&
    part.sizeMb === null &&
    part.state === 'absent' &&
    !part.parked
  );
}

/** A part of ours is in memory or on its way in: what «Усе з памʼяті» has something to do with (a part the engine holds that no load of ours put there is not ours). */
const isInMemory = (part: MemoryPart): boolean =>
  !part.untracked &&
  (part.state === 'loaded' || part.state === 'loading' || part.state === 'waiting');

/** Why «Усе з памʼяті» cannot work now: a job or a call holds a part. Null while it can. */
function unloadReasonOf(memory: ModelMemory): string | null {
  const blocker = memory.parts.find((part) => part.state === 'loaded' && !canUnload(part).ok);
  return blocker === undefined ? null : unloadReason(blocker);
}

/**
 * What the foot draws: «Усе з памʼяті» alone, and only while something is in memory.
 */
export interface FootState {
  /** «Усе з памʼяті»: null while nothing is in memory (it is not drawn); else the reason it cannot work (a job holds a part, no backend), null while it can. */
  unloadAll: { disabled: string | null } | null;
}

/**
 * The foot: «Усе з памʼяті» while a part is held, loading or waiting (the assistant included; the bare engine is not a part
 * in memory), refused while a job holds a part, and not drawn with nothing in memory. With the backend `lost` nothing can be asked: the button
 * stays, refused. «Усе в памʼять» is the agents' (`memory.load` of the chosen set), not the window's.
 */
export function footOf(memory: ModelMemory, lost = false): FootState {
  if (!memory.parts.some(isInMemory)) {
    return { unloadAll: null };
  }
  return { unloadAll: { disabled: lost ? w().common.noLink : unloadReasonOf(memory) } };
}

/**
 * What the Generate button's tooltip says about the panel's model: «Модель завантажується» while a part of it is on its
 * way, «Модель не завантажена в памʼять» while a part of a manual type is not held (a part of an «Автоматично» type loads by
 * itself, so it says nothing), else null. The button's ETA slot is never touched.
 */
export function modelHintOf(
  memory: ModelMemory | undefined,
  modelId: string | null,
): string | null {
  const state = modelStandingOf(memory, modelId);
  if (state === 'loading') {
    return words().view.modelLoading;
  }
  return state === 'absent' ? words().view.modelNotLoaded : null;
}

/** Where the panel's model stands in memory: a part of a manual type on its way in (`loading`) or out of memory (`absent`), else null. */
function modelStandingOf(
  memory: ModelMemory | undefined,
  modelId: string | null,
): 'loading' | 'absent' | null {
  if (memory === undefined || modelId === null) {
    return null;
  }
  const parts = memory.parts.filter(
    (part) => part.role !== 'llm' && !part.auto && part.models.includes(modelId),
  );
  if (parts.some((part) => part.state === 'loading' || part.state === 'waiting')) {
    return 'loading';
  }
  return parts.some((part) => part.state === 'absent' || part.state === 'failed') ? 'absent' : null;
}

/** What the «Модель» cell knows of the panel's model besides the memory: its files are not all on disk, and the files of it on the download chain. */
export interface ModelFacts {
  filesMissing: boolean;
  /** The model's files queued or downloading now, each with the studio's figure for the model's whole download. */
  downloads: readonly { state: 'queued' | 'downloading'; run: { percent: number } }[];
}

/**
 * The word on the «Модель» cell's label line, as the «Асистент» cell has one: «завантажується 39%» while the model's files are on the
 * download chain, «немає файлів» while some are missing, else null. Memory is never said here: a job loads the model itself,
 * and the button's tooltip tells where it stands.
 */
export function modelCaptionOf(facts: ModelFacts): string | null {
  const percent = modelDownloadPercent(facts.downloads);
  if (percent !== null) {
    return words().view.downloading(formatPercent(percent));
  }
  return facts.filesMissing ? w().web.shared.lib.engineWords.modelFilesMissingShort : null;
}

/** The percent of the model's download, 0 to 100, as the studio says it for the whole download (`run` of the file that runs); null when no file is on the chain. */
export function modelDownloadPercent(downloads: ModelFacts['downloads']): number | null {
  const shown = downloads.find((file) => file.state === 'downloading') ?? downloads[0];
  return shown === undefined ? null : shown.run.percent;
}

/** The helper is on its way in for a call: loading or waiting, or parked (its VRAM went to a frame), which starts again with the call in both modes. */
const helperComesIn = (helper: MemoryPart): boolean =>
  helper.state === 'loading' || helper.state === 'waiting' || helper.parked;

/**
 * ✦'s words from the helper's part in memory, or null when the usual ones stand: «Асистент завантажується» while a call
 * waits for the load (or for a parked helper to come back), «Асистент не завантажений у памʼять» before a press with the part out (a manual type), and the stale
 * server's «Асистент: gemma-4-12b | вибрано іншу».
 */
export function helperHintOf(
  helper: MemoryPart | undefined,
  phase: 'idle' | 'waiting' | 'paused' | 'running',
): string | null {
  if (helper === undefined || phase === 'paused') {
    return null; // a call held by the pause waits for the pause, not for the helper
  }
  if (phase !== 'idle') {
    return helperComesIn(helper) ? words().view.helperLoading : null;
  }
  if (!helper.auto && !helper.parked && (helper.state === 'absent' || helper.state === 'failed')) {
    return words().view.helperNotLoaded;
  }
  return helper.state === 'loaded' && helper.stale
    ? words().view.helperStale(shownName(helper))
    : null;
}

/**
 * The reading says the helper is out of memory and loads only by hand (a manual type, absent or failed): a call would be refused,
 * so a caller shows the load toast without calling. False when it is loaded, unknown (no reading yet), «Автоматично», parked
 * (a call starts it again) or on its way.
 */
export function helperOutOf(helper: MemoryPart | undefined): boolean {
  return helper !== undefined && !helper.auto && !helper.parked && isOut(helper);
}

/** How the engine's exit is told, by what ended it: the engine block's line says it, the offer toast adds the engine's name before it. */
const exitWords = () => w().web.entities.memory.engine.exit;

/** Why frames wait and how many, with `text` empty when the cause is only that a part they need is not in memory. */
export interface WaitingRow {
  /** The cause after an engine exit, with the engine named («Рушій зупинився після помилки CUDA»); empty for frames that simply wait for a part to be put in. */
  text: string;
  /** The same without the name («зупинився після помилки CUDA»), the engine block's line; empty with `text`. */
  reason: string;
  /** How many frames wait. */
  waiting: number;
}

/**
 * Why frames wait: after an engine exit with jobs waiting, the cause and the count (the engine block tells it, the offer toast too); else,
 * when frames wait for a part that is not in memory, the count alone. Null when no frame waits.
 */
export function alertOf(memory: ModelMemory): WaitingRow | null {
  const alert = memory.engine?.alert;
  if (alert !== null && alert !== undefined && alert.waiting > 0) {
    const reason = exitWords()[alert.by];
    return { text: words().engine.exitNamed(reason), reason, waiting: alert.waiting };
  }
  // the same frame needs several parts: the most any one part is needed by is the number of frames that wait
  const needed = memory.parts.filter((part) => part.neededBy > 0 && isOut(part));
  const waiting = Math.max(0, ...needed.map((part) => part.neededBy));
  return waiting === 0 ? null : { text: '', reason: '', waiting };
}

/**
 * The alert's «Потрібне в памʼять»: the parts the waiting jobs need that are not in memory. Not the whole chosen set:
 * an LLM the waiting frames do not need stays out (`loadAllKeys` is the foot's).
 */
export function neededKeysOf(memory: ModelMemory): MemoryPartKey[] {
  return memory.parts.filter((part) => part.neededBy > 0 && isOut(part)).map((part) => part.key);
}

/**
 * The PC's figures as the window last read them: the GPU and RAM readings, the two load percents and when a fresh reading came.
 * The studio answers a stale probe with no GPU, and `memory.changed` carries no load percent, so a figure that is missing is not
 * «—»: the window keeps the last one until a new one comes (no flicker).
 */
export interface KeptFigures {
  gpu: ModelMemory['gpu'];
  ram: ModelMemory['ram'];
  cpuLoadPct: number | null;
  gpuLoadPct: number | null;
  /** When the last fresh reading was taken; null before one. */
  freshAt: string | null;
}

/** Nothing read yet. */
export const NO_FIGURES: KeptFigures = {
  gpu: null,
  ram: null,
  cpuLoadPct: null,
  gpuLoadPct: null,
  freshAt: null,
};

/**
 * Fills what the new reading lacks with the last one: a stale probe keeps the GPU and RAM figures (the line «дані
 * застаріли | hh:mm» says how old they are, `freshAt`), and a load percent that did not come stays the last one. A reading that
 * is fresh and has no GPU means there is none: that is not kept. Answers the reading to draw and the figures to keep next.
 */
export function keepFigures(
  kept: KeptFigures,
  next: ModelMemory,
): { memory: ModelMemory; kept: KeptFigures } {
  const gpuBase = next.gpu ?? (next.fresh ? null : kept.gpu);
  const gpuLoadPct = gpuBase === null ? null : (gpuBase.utilizationPct ?? kept.gpuLoadPct);
  const gpu = gpuBase === null ? null : { ...gpuBase, utilizationPct: gpuLoadPct };
  const ram = next.ram ?? (next.fresh ? null : kept.ram);
  const cpuLoadPct = next.cpuLoadPct ?? kept.cpuLoadPct;
  return {
    memory: { ...next, gpu, ram, cpuLoadPct },
    kept: { gpu, ram, cpuLoadPct, gpuLoadPct, freshAt: next.fresh ? next.at : kept.freshAt },
  };
}

/** How one memory (RAM or VRAM) reads in the top bar: `held` (a model sits in it), `loading` (one is on its way in), `empty`. */
export type MemoryLight = 'held' | 'loading' | 'empty';

/** The two lights of the top bar's memory pill. */
export interface MemoryLights {
  ram: MemoryLight;
  vram: MemoryLight;
}

/** The memories each place of a part lights: a part in parts lights both. */
const HELD_IN: Readonly<Record<ReturnType<typeof placeNow>, (keyof MemoryLights)[]>> = {
  ram: ['ram'],
  vram: ['vram'],
  split: ['ram', 'vram'],
};

/** The lights one part raises: a load goes where it is placed (RAM for the CPU or a RAM placement), a move to RAM goes to RAM, a part in memory holds. */
function partLights(part: MemoryPart): Partial<MemoryLights> {
  const goesToRam = part.device === 'cpu' || part.placement === 'ram';
  switch (part.state) {
    case 'loading':
    case 'waiting':
      return goesToRam ? { ram: 'loading' } : { vram: 'loading' };
    case 'offloading':
      return { ram: 'loading' };
    case 'loaded':
    case 'unloading':
      return Object.fromEntries(HELD_IN[placeNow(part)].map((which) => [which, 'held']));
    default:
      return {};
  }
}

/**
 * The top bar's RAM and VRAM icons: a memory is `held` while a part of ours sits in it (a part in parts lights both;
 * a part on the CPU or placed in RAM, RAM only; a part of the engine that no load of ours put there is not counted), `loading` while a
 * load or a move into it runs (the pill pulses), `empty` otherwise. A load wins over a hold, so the icon pulses while the move lasts.
 * With no reading both are empty.
 */
export function memoryLights(memory: ModelMemory | undefined): MemoryLights {
  const lights: MemoryLights = { ram: 'empty', vram: 'empty' };
  for (const part of memory?.parts ?? []) {
    for (const [which, light] of Object.entries(part.untracked ? {} : partLights(part))) {
      if (lights[which as keyof MemoryLights] !== 'loading') {
        lights[which as keyof MemoryLights] = light;
      }
    }
  }
  return lights;
}
