import { offeredName } from '@onart/contracts';

/*
 * What a LoRA card states for drawing: the lines of a README (already plain text, so a table row
 * is its cells joined by « · ») that give a strength, steps, cfg, a sampler, a scheduler or a size to draw at, as a key-value
 * line, a table row or a sentence. A line about training, a condition (`if`, `when`), or another file of the repo gives
 * nothing. Pure string work; the sibling of `usage.ts`, which leaves exactly these lines out.
 */

/** The sampler and scheduler names the model lists: a card's word counts only when it is one of them. */
export interface SettingsVocab {
  readonly samplers: readonly string[];
  readonly schedulers: readonly string[];
}

/** A value the card states, with the line that states it. */
export interface CardValue<T> {
  readonly value: T;
  readonly line: string;
}

/** What a card states for drawing; each setting present only when a line states it. */
export interface CardSettings {
  readonly strength?: CardValue<number>;
  readonly steps?: CardValue<number>;
  readonly cfg?: CardValue<number>;
  readonly sampler?: CardValue<string>;
  readonly scheduler?: CardValue<string>;
  readonly longSide?: CardValue<number>;
}

const NUMBER = String.raw`(\d+(?:\.\d+)?)`;
/** A number or a range of two (`0.6–0.8`, `4 to 8`): two capture groups. */
const RANGE = String.raw`${NUMBER}(?:\s*(?:-|–|—|~|to)\s*${NUMBER})?`;
/** What may stand between a key and its value: a colon, an equals sign, a bracket, a few joining words. */
const GAP = String.raw`[\s:=：(]*(?:(?:of|to|at|is|are|around|about|between|set|from|~)\s+)*`;

/** A line about training, not use: its numbers describe how the file was made. */
const TRAINING =
  /\b(?:train(?:ed|ing|s)?|epochs?|dataset|batch|learning[\s_-]?rate|optimi[sz]er|rank|alpha|fine-?tun\w*)\b|训练/i;

/** Where a clause about training starts: a sentence is cut there, so the training clause is dropped and the settings beside it stay. */
const BEFORE_TRAINING = new RegExp(`(?=${TRAINING.source})`, 'i');

/** A line that holds only under a condition: its value is not the unconditional recommendation. */
const CONDITIONAL = /\b(?:if|when|unless)\b/i;

/** A file of the repo named in a line (`foo_turbo.safetensors`). */
const FILE_NAME = /[\w.\-/]+\.(?:safetensors|ckpt|pt|pth|bin|gguf)\b/gi;

/** The lowest and highest value of each number setting that can be an inference value at all. */
const SANE = { strength: [-4, 4], steps: [1, 150], cfg: [0, 30] } as const;

/** The middle of the range a pair of captures holds, rounded to two decimals. */
const middle = (low: string | undefined, high: string | undefined): number | undefined => {
  if (low === undefined) {
    return undefined;
  }
  const value = high === undefined ? Number(low) : (Number(low) + Number(high)) / 2;
  return Math.round(value * 100) / 100;
};

/** The first number the patterns find in `text`: a range gives its middle. */
const numberBy = (text: string, patterns: readonly RegExp[]): number | undefined => {
  for (const pattern of patterns) {
    const found = pattern.exec(text);
    const value = middle(found?.[1], found?.[2]);
    if (value !== undefined) {
      return value;
    }
  }
  return undefined;
};

const keyed = (key: string): RegExp => new RegExp(`${key}${GAP}${RANGE}`, 'i');

const STRENGTH = [
  keyed(
    String.raw`(?:\b(?:lora|adapter)[\s_-]*(?:strength|weight|scale|multiplier)|\b(?:strength|multiplier|weight))\b`,
  ),
];
const STEPS = [
  keyed(String.raw`(?<![a-z])steps\b`),
  new RegExp(String.raw`${RANGE}[\s-]*steps?\b`, 'i'),
];
const CFG = [
  keyed(String.raw`(?<![a-z])(?:true[\s_-]*)?(?:cfg|guidance)(?:[\s_-]*(?:scale|value))?(?![a-z])`),
];
/** A size to generate at: only a line that says so (recommended, best, output…), never a bare «resolution». */
const SIZE =
  /\b(?:recommended|suggested|best|ideal|optimal|generate[sd]?|output)\b[^.\n]{0,25}?\b(?:resolution|size|dimensions?)\b[^\d\n]{0,12}(\d{3,5})(?:\s*[x×*]\s*(\d{3,5}))?/i;

/** The settings `kind` of a number setting, in its sane range and whole when it counts steps. */
const withinSane = (kind: keyof typeof SANE, value: number | undefined): number | undefined => {
  const [low, high] = SANE[kind];
  const taken = value !== undefined && kind === 'steps' ? Math.round(value) : value;
  return taken !== undefined && taken >= low && taken <= high ? taken : undefined;
};

/** The model's own spelling of the sampler or scheduler a line names after `key` (or right before it): `undefined` when it names none the model lists. */
const choiceBy = (text: string, key: string, offered: readonly string[]): string | undefined => {
  const at = text.search(new RegExp(String.raw`(?<![a-z])${key}\b`, 'i'));
  if (at < 0) {
    return undefined;
  }
  const split = (part: string): string[] =>
    part.split(/[\s/,;|+()=:：]+/).filter((one) => one !== '');
  const after = split(text.slice(at + key.length, at + key.length + 60));
  const before = split(text.slice(0, at)).slice(-1);
  return [...after, ...before]
    .map((token) => offeredName(offered, token))
    .find((name) => name !== undefined);
};

/** The long side of the size a line says to generate at. */
const sizeBy = (text: string): number | undefined => {
  const found = SIZE.exec(text);
  const side =
    found?.[1] === undefined ? undefined : Math.max(Number(found[1]), Number(found[2] ?? 0));
  return side !== undefined && side >= 256 && side <= 8192 ? side : undefined;
};

/** The line as one tidy sentence: list marks, emphasis and backticks gone, a table row written as `key: value`. */
const tidy = (line: string): string => {
  const text = line
    .replace(/^[\s>*•\-–]+/, '')
    .replaceAll(/[*`]{1,3}/g, '')
    .replaceAll(/\s+/g, ' ')
    .trim();
  const cells = text
    .split(/\s·\s|\|/)
    .map((cell) => cell.trim())
    .filter((cell) => cell !== '');
  const [key, ...rest] = cells;
  return cells.length >= 2 && key !== undefined ? `${key}: ${rest.join(' ')}` : text;
};

/** A line cut into its sentences and, at a mention of training, its clauses (markdown joins a paragraph's lines into one, with no full stop between them). */
const sentences = (line: string): string[] =>
  tidy(line)
    .split(/(?<=[.!?;。])\s+/)
    .flatMap((sentence) => sentence.split(BEFORE_TRAINING))
    .filter((sentence) => sentence !== '');

/** A file's name in lower case, without its folders (`/` or the catalog's `\`) or its extension. */
const stemOf = (file: string): string =>
  file
    .toLowerCase()
    .replace(/\.[^.\\/]+$/, '')
    .split(/[\\/]/)
    .pop() ?? '';

/** Whether the line speaks of another file of the repo and not of this one (`stem`, as `stemOf` gives it). */
const tiedToOtherFile = (text: string, stem: string): boolean => {
  const names = text.match(FILE_NAME) ?? [];
  return names.length > 0 && !names.some((name) => stemOf(name) === stem);
};

type Reader = (text: string, vocab: SettingsVocab) => number | string | undefined;

/** How each setting is read from a line. */
const READERS: readonly (readonly [keyof CardSettings, Reader])[] = [
  ['strength', (text) => withinSane('strength', numberBy(text, STRENGTH))],
  ['steps', (text) => withinSane('steps', numberBy(text, STEPS))],
  ['cfg', (text) => withinSane('cfg', numberBy(text, CFG))],
  ['sampler', (text, vocab) => choiceBy(text, 'sampler', vocab.samplers)],
  ['scheduler', (text, vocab) => choiceBy(text, 'scheduler', vocab.schedulers)],
  ['longSide', (text) => sizeBy(text)],
];

/**
 * The settings a card states for drawing with the file `file` (its catalog name): each from the first line of the card, in card
 * order, that states it. A range gives its middle; a sampler or scheduler counts only when `vocab` lists it (the model's own
 * spelling is returned). A line about training, a conditional line, or one tied to another file of the repo is skipped.
 * `readme` is plain text.
 */
export function cardSettings(readme: string, file: string, vocab: SettingsVocab): CardSettings {
  const stem = stemOf(file);
  const found: Record<string, CardValue<number | string>> = {};
  for (const text of readme.split('\n').flatMap(sentences)) {
    if (
      text === '' ||
      TRAINING.test(text) ||
      CONDITIONAL.test(text) ||
      tiedToOtherFile(text, stem)
    ) {
      continue;
    }
    for (const [key, read] of READERS) {
      const value = found[key] === undefined ? read(text, vocab) : undefined;
      if (value !== undefined) {
        found[key] = { value, line: text.slice(0, 200) };
      }
    }
  }
  return found;
}
