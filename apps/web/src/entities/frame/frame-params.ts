import { ASPECT_PRESETS, isGeneratedFrame, lowestTerms, ratioOfAspect } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import { profileWord } from '../../shared/lib/index.ts';
import { ratioIconName } from '../../shared/ui/index.ts';
import { pairLabel } from './frame-size.ts';

import type { IconName, RatioIconName } from '../../shared/ui/index.ts';
import type {
  Aspect,
  Frame,
  GeneratedFrame,
  JobSettled,
  ModelInfo,
  ModelModeInfo,
} from '@onart/contracts';

/** Names the viewer and the tile's hint show instead of ids, when the model list has loaded. */
export interface InfoNames {
  /** The model's display name. */
  model?: string | undefined;
  /** The profile's display label. */
  profile?: string | undefined;
  /** The model's modes: what a frame's mode takes tells an area edit from a detail version of the same mask. */
  modes?: readonly ModelModeInfo[] | undefined;
}

/** The words the viewer's rows and the tile's hint share for a run's parameters (one owner for each term). */
export const PARAM_LABEL = {
  get size() {
    return w().web.entities.frame.params.size;
  },
  get steps() {
    return w().web.entities.frame.params.steps;
  },
  get cfg() {
    return w().web.entities.frame.params.cfg;
  },
  get seed() {
    return w().web.entities.frame.params.seed;
  },
} as const;

/**
 * The steps row of a generated frame: the requested count, or «12 з 25» when the rest were skipped and the frame was finished from the
 * steps done (`stepsDone`) of the steps its sampler pass had (`stepsTotal`: fewer than `steps` on an img2img or a `denoise` pass).
 */
export function stepsLabel(
  frame: Pick<GeneratedFrame, 'steps' | 'stepsDone' | 'stepsTotal'>,
): string {
  return frame.stepsDone === undefined || frame.stepsTotal === undefined
    ? String(frame.steps)
    : w().web.entities.frame.params.stepsDone(frame.stepsDone, frame.stepsTotal);
}

/** A frame's file name with its extension: `red-scarf_qwen21_sketch_s201.png`. */
export function frameFileName(frame: Pick<Frame, 'files'>): string {
  const path = frame.files.image.win;
  return path.slice(path.lastIndexOf('\\') + 1);
}

/** `1.5`, `2.5`, `1`: a number without trailing zeros, at most two decimals. */
export function numberLabel(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/** A LoRA's catalog name for people, with its strength: no folder, no extension (`ink ×0.75`). */
export function loraLabel(name: string, strength: number): string {
  const base = name.slice(name.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');
  return `${base} ×${numberLabel(strength)}`;
}

/** A frame's pixel size as the viewer and the tile's hint read it: «1024 × 1536 px». */
export function sizeLabel(frame: Pick<Frame, 'width' | 'height'>): string {
  return `${String(frame.width)} × ${String(frame.height)} px`;
}

/** A frame's pixel size as a tile says it under the pointer: «1K» of a 1024 square, «2K×1K», «1024×1536» of any other (`pairLabel`). */
export function sizeChip(frame: Pick<Frame, 'width' | 'height'>): string {
  return pairLabel(frame);
}

/** The most a term of a ratio shown to the user may have: three digits are a size, not a ratio. */
const MAX_SHOWN_TERM = 99;

/**
 * The ratio a request asked for, as the tile's card says it: a named ratio (`16:9`) as it was set; an exact size in lowest
 * terms (`1024×1536` is `2:3`), or, when a term of that would pass two digits, the nearest ratio of `offered` (the parameters
 * panel's: `ModelInfo.aspects`, else the presets) with `approx`. Pure.
 */
export function requestRatio(
  aspect: Aspect,
  offered: readonly string[] = ASPECT_PRESETS,
): { ratio: string; approx: boolean } {
  if (typeof aspect === 'string') {
    return { ratio: aspect, approx: false };
  }
  const { w, h } = lowestTerms(aspect.width, aspect.height);
  if (Math.max(w, h) <= MAX_SHOWN_TERM) {
    return { ratio: `${String(w)}:${String(h)}`, approx: false };
  }
  const target = aspect.width / aspect.height;
  const distance = (ratio: string): number => Math.abs(Math.log(ratioOfAspect(ratio) / target));
  const nearest = offered.reduce((best, next) => (distance(next) < distance(best) ? next : best));
  return { ratio: nearest, approx: true };
}

/** A profile's name as the parameters panel says it: the built-in ones in Ukrainian, an adapter's own by its label, else the id. */
function profileNameOf(model: ModelInfo | undefined, name: string): string | undefined {
  return profileWord(name) ?? model?.profiles.find((profile) => profile.name === name)?.label;
}

/** The display names of a frame's model and profile in `model`'s entry of `models.list` (absent while it has not loaded). */
export function frameNames(model: ModelInfo | undefined, frame: Frame | undefined): InfoNames {
  return {
    model: model?.name,
    profile:
      frame !== undefined && isGeneratedFrame(frame)
        ? profileNameOf(model, frame.profile)
        : undefined,
    modes: model?.modes,
  };
}

/**
 * The trash's words for a frame whose project was deleted while it lay in the trash: «з видаленої колекції Банер».
 * Undefined for any other frame: a live project is no news.
 */
export function trashSource(
  frame: Pick<Frame, 'projectDeleted' | 'projectName'>,
): string | undefined {
  return frame.projectDeleted === true
    ? w().web.entities.frame.fromDeletedCollection(frame.projectName)
    : undefined;
}

/**
 * The name of the project a trashed frame came from when that project is itself in the trash and can come back whole
 * (`projectTrashed`): the restore dialog's «Відновити колекцію «X»». Undefined for a living project and for a buried one.
 */
export function revivableName(
  frame: Pick<Frame, 'projectDeleted' | 'projectTrashed' | 'projectName'>,
): string | undefined {
  return frame.projectDeleted === true && frame.projectTrashed === true
    ? (frame.projectName ?? '')
    : undefined;
}

/**
 * The hint's first lines: the file name, then — in «Обране» and a collection's view, where the project is told (`where`) — the project's
 * line, and in the trash, on a line of its own, where the frame came from when that project is gone.
 */
const headOf = (frame: Frame, where?: string): string[][] => {
  const source = trashSource(frame);
  return [
    [frameFileName(frame)],
    ...(where === undefined ? [] : [[where]]),
    ...(source === undefined ? [] : [[source]]),
  ];
};

/** One fact of a tile's hint, said by an icon and its value with no label: the model, the ratio, the steps. */
export interface TipCell {
  icon: IconName | RatioIconName;
  value: string;
  /** The step runs now (its job is on the tile): the card draws it in the meta tone. */
  working?: boolean;
}

/**
 * What a finished tile's hint says, as the card draws it: the `head` lines (the file name), the row of `cells` (none to three, in
 * the card's own widths), and the `prompt`. `text` is the same words as plain text: the summary that arms the bubble.
 */
export interface FrameCard {
  text: string;
  /** The file name; under it, where the view tells it, the project's line and, in the trash, where the frame came from. A job in work: the profile's name, or none (the card draws no head and no hairline for it). */
  head: string[];
  /** When the shown picture was made, at the right of the file name's line («14:20», «9 груд., 11:42»); absent for a job in work. */
  date?: string | undefined;
  /** What was done to the frame after it was made, oldest first, one cell a step, the step in work last; none for a frame nothing was done to (the card draws no hairline for it). */
  chain: TipCell[];
  /** The model, the ratio and the steps of a generated frame; none of an imported picture (its size is on the tile). */
  cells: TipCell[];
  /** The prompt, its whitespace folded to single spaces (the card cuts it at three lines); with `whole` (Shift held) as written. Empty: none. */
  prompt: string;
  /** The whole prompt is shown (Shift): the card cuts nothing. */
  whole: boolean;
}

/** What a request says of the frame's shape, for the card's ratio cell. */
export interface TipRequest {
  /** The request's format; absent: the frame's own size stands for it. */
  aspect?: Aspect | undefined;
  /** The ratios the parameters panel offers for the frame's model (`ModelInfo.aspects`); absent: the presets. */
  offered?: readonly string[] | undefined;
}

/** The ratio cell of a generated frame: what its request set (`requestRatio`), else the ratio its own size gives; `size` follows it where the tile does not say it. */
function ratioCell(
  frame: Pick<Frame, 'width' | 'height'>,
  { aspect, offered }: TipRequest,
  size?: string,
): TipCell {
  const { ratio, approx } = requestRatio(
    aspect ?? { width: frame.width, height: frame.height },
    offered,
  );
  return {
    icon: ratioIconName(ratio) ?? 'ratio-1-1',
    value: `${approx ? '≈' : ''}${ratio}${size === undefined ? '' : ` ${size}`}`,
  };
}

/**
 * What a tile says on hover: the file name, then one row of the facts a tile's reader needs at a glance — the model, the ratio the
 * request set (`requestRatio`; `size` beside it where the tile has no room to say it) and the steps — and the prompt, cut by the card at three lines or, with `whole`
 * (Shift held), all of it. The strengths, the seed, the LoRAs and the profile are the viewer's. An imported picture has no parameters:
 * its name alone. `where` is the line that names the frame's project (`projectLine`), given in the views that gather frames of
 * several projects; it stands under the file name.
 */
export function frameTip(
  frame: Frame,
  names: InfoNames,
  whole: boolean,
  {
    where,
    request = {},
    size,
    date,
    chain = [],
  }: {
    where?: string | undefined;
    request?: TipRequest | undefined;
    size?: string | undefined;
    /** When the shown picture was made, as the card says it (the view's `turnTime`). */
    date?: string | undefined;
    /** What was done to the frame since, oldest first (`chainOf`), the step in work last. */
    chain?: readonly TipCell[] | undefined;
  } = {},
): FrameCard {
  const generated = isGeneratedFrame(frame);
  return cardOf(
    headOf(frame, where).flat(),
    generated
      ? [
          { icon: 'model-diffusion', value: names.model ?? frame.model },
          ratioCell(frame, request, size),
          { icon: 'steps', value: stepsLabel(frame) },
        ]
      : [],
    generated ? frame.prompt : '',
    { whole, date, chain },
  );
}

/** What a card says besides its head, cells and prompt. */
interface CardExtras {
  /** The prompt is shown whole (Shift). */
  whole: boolean;
  date?: string | undefined;
  chain?: readonly TipCell[] | undefined;
}

/** The card of `head`, `cells` and the prompt `raw`; one owner of its text and of the prompt's folding for a frame and for a job. */
function cardOf(
  head: string[],
  cells: TipCell[],
  raw: string,
  { whole, date, chain = [] }: CardExtras,
): FrameCard {
  const prompt = raw.trim();
  return {
    // the date and the steps are in the summary too: a bubble that learns them while it is open is placed again for its new size;
    // the prompt joins it only when shown whole: Shift changes the text
    text: [
      ...head,
      ...(date === undefined ? [] : [date]),
      ...(cells.length > 0 ? [cells.map((cell) => cell.value).join(' | ')] : []),
      ...(chain.length > 0 ? [chain.map((cell) => cell.value).join(' | ')] : []),
      ...(whole && prompt !== '' ? [prompt] : []),
    ].join('\n'),
    head,
    date,
    chain: [...chain],
    cells,
    prompt: whole ? prompt : prompt.replace(/\s+/g, ' '),
    whole,
  };
}

/** What a pending job says about itself: the model, the prompt and what core settled for it. */
interface JobFacts {
  model: string;
  /** The whole prompt (Shift shows it all); the job's own line when the request is not at hand. */
  prompt: string;
  /** What core settled for the frame in front; null while it is not known: the card then says the model alone. */
  settled: JobSettled | null;
}

/**
 * What a tile in work says on hover: the finished tile's card (`frameTip`) from the job's `settled` parameters (core's own
 * resolution, never worked out again here) and the prompt; with nothing settled yet, the model alone. The file name is not known yet, so the head is the profile's name (none
 * while it is unknown); the ratio cell always says the size beside it, as «16:9 1920×1080» (a tile in work has no size chip).
 * `model` is its entry of `models.list`, once loaded: the names, and the ratios the panel offers.
 */
export function jobCard(job: JobFacts, model: ModelInfo | undefined, whole: boolean): FrameCard {
  const { settled } = job;
  const modelCell: TipCell = { icon: 'model-diffusion', value: model?.name ?? job.model };
  if (settled === null) {
    return cardOf([], [modelCell], job.prompt, { whole });
  }
  const profile = profileNameOf(model, settled.profile);
  return cardOf(
    profile === undefined ? [] : [profile],
    [
      modelCell,
      ratioCell(
        settled,
        { offered: model?.aspects },
        `${String(settled.width)}×${String(settled.height)}`,
      ),
      { icon: 'steps', value: String(settled.steps) },
    ],
    job.prompt,
    { whole },
  );
}
