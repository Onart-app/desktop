import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { EngineFlagReason } from '@onart/contracts';

/**
 * The extra start flags the user may add to the engine (`engine.flags`): which words the studio refuses and which the engine
 * does not know. Pure but for {@link readEngineFlagNames}.
 */

/**
 * The flags `launch.py` sets or forbids (its `MANAGED_FLAGS`; a test reads the file and fails on a difference). The launcher exits
 * with 2 on any of them, so every job would fail.
 */
export const MANAGED_ENGINE_FLAGS: readonly string[] = [
  '--listen',
  '--port',
  '--base-directory',
  '--extra-model-paths-config',
  '--front-end-root',
  '--front-end-version',
  '--enable-cors-header',
  '--whitelist-custom-nodes',
  '--disable-all-custom-nodes',
  '--windows-standalone-build',
  '--enable-assets',
  '--enable-agent',
];

/** `launch.py`'s `MANAGED_PATTERN` as a whole-word match: every `--…-directory` flag and the Manager's. */
export const MANAGED_ENGINE_FLAG_PATTERN = /^--(?:[a-z0-9-]+-directory|enable-manager[a-z0-9-]*)$/;

/**
 * The flags the studio depends on or that end the engine at once. `--enable-dynamic-vram` beats the `--disable-dynamic-vram`
 * the studio passes and its figures need classic loading; the preview flags are the studio's; TLS and `--multi-user` break its plain
 * HTTP client of one user; the rest open a browser, exit, or print and exit. `--reserve-vram` and `--cache-ram` are the memory
 * ceilings' (`memoryCapArgs`): a second one would end the parser or undo the ceiling.
 */
const STUDIO_ENGINE_FLAGS: readonly string[] = [
  '--enable-dynamic-vram',
  '--reserve-vram',
  '--cache-ram',
  '--preview-method',
  '--preview-size',
  '--tls-keyfile',
  '--tls-certfile',
  '--multi-user',
  '--auto-launch',
  '--quick-test-for-ci',
  '--debug-hang',
  '--list-feature-flags',
  '--help',
];

const REFUSED: ReadonlyMap<string, 'managed' | 'studio'> = new Map([
  ...MANAGED_ENGINE_FLAGS.map((flag) => [flag, 'managed'] as const),
  ...STUDIO_ENGINE_FLAGS.map((flag) => [flag, 'studio'] as const),
]);

/** What the engine's parser says of one flag: how many values it takes, a number's type, and the exclusive group it is in. */
export interface EngineFlagSpec {
  readonly min: number;
  readonly max: number;
  readonly number?: 'int' | 'float';
  readonly group?: string;
  /** Every name the parser takes for this option, itself included (for a parser whose help lists them together, such as llama.cpp's). */
  readonly aliases?: readonly string[];
}

/** What an engine's argument parser takes (`comfy/cli_args.py`) and the flags the studio itself passes this install. */
export interface EngineFlagNames {
  readonly flags: ReadonlyMap<string, EngineFlagSpec>;
  readonly own: readonly string[];
}

/**
 * What a parser's refusals depend on besides the names it lists: whether it takes whole names only (argparse also takes an
 * unambiguous abbreviation), and which names the studio owns (refused before the parser's own judgement). ComfyUI's are
 * {@link COMFY_FLAG_RULES}.
 */
export interface EngineFlagRules {
  readonly exact: boolean;
  /** Why the studio would not pass this lower-case name whatever the parser says, or `undefined`. */
  readonly refused: (
    lower: string,
    known: EngineFlagNames | undefined,
  ) => EngineFlagReason | undefined;
}

/** A refused word: the word as given, why, and for a `conflict` the flag it cannot stand beside. */
export interface EngineFlagRefusal {
  readonly flag: string;
  readonly reason: EngineFlagReason;
  readonly with?: string;
}

/** The length under which a prefix is no abbreviation of a flag (`launch.py` ignores `--` and one-letter prefixes). */
const MIN_ABBREVIATION = 2;

const CALL = /(\w+)\.add_argument\(\s*["'](--[A-Za-z0-9_-]+)["']/g;
const GROUP = /(\w+)\s*=\s*\w+\.add_mutually_exclusive_group\(/g;
const NO_VALUE = /\baction\s*=\s*["']store_(?:true|false)["']/;
const NARGS = /\bnargs\s*=\s*["']([?*+])["']/;
const NUMBER_TYPE = /\btype\s*=\s*(int|float)\b/;
const NARGS_VALUES: Readonly<Record<string, readonly [number, number]>> = {
  '?': [0, 1],
  '*': [0, Infinity],
  '+': [1, Infinity],
};
const NUMBERS = {
  int: /^[+-]?\d+$/,
  float: /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/,
} as const;

/** What one `add_argument` call says, read before its help text, whose words could read as an argument. */
const specOf = (call: string, group: string | undefined): EngineFlagSpec => {
  const help = call.search(/\bhelp\s*=/);
  const args = help < 0 ? call : call.slice(0, help);
  const nargs = NARGS_VALUES[NARGS.exec(args)?.[1] ?? ''];
  const [min, max] = NO_VALUE.test(args) ? [0, 0] : (nargs ?? [1, 1]);
  const number = NUMBER_TYPE.exec(args)?.[1] as 'int' | 'float' | undefined;
  return {
    min,
    max,
    ...(number === undefined ? {} : { number }),
    ...(group === undefined ? {} : { group }),
  };
};

/** What a `cli_args.py` says of its flags, `undefined` when it names none. `own`: the flags the studio itself passes beside them. */
export const parseEngineFlagNames = (
  source: string,
  own: readonly string[] = [],
): EngineFlagNames | undefined => {
  const groups = new Set([...source.matchAll(GROUP)].map((found) => found[1]));
  const calls = [...source.matchAll(CALL)];
  const flags = new Map(
    calls.map((call, at): [string, EngineFlagSpec] => [
      call[2] ?? '',
      specOf(
        source.slice(call.index, calls[at + 1]?.index),
        groups.has(call[1]) ? call[1] : undefined,
      ),
    ]),
  );
  return flags.size === 0 ? undefined : { flags, own };
};

/**
 * What the installed ComfyUI's parser takes, read from its `comfy/cli_args.py` with no process; `undefined` when the file cannot be
 * read (nothing is then judged against it).
 */
export const readEngineFlagNames = async (
  comfyDir: string,
  own: readonly string[] = [],
): Promise<EngineFlagNames | undefined> => {
  const source = await readFile(join(comfyDir, 'comfy', 'cli_args.py'), 'utf8').catch(
    () => undefined,
  );
  return source === undefined ? undefined : parseEngineFlagNames(source, own);
};

/** The flag a word names: the part before `=`, as the parser reads it. */
const nameOf = (word: string): string => word.split('=', 1)[0] ?? word;

/** What a word is judged against: the parser's names (when known) and the rules of this engine. */
interface Judge {
  readonly known: EngineFlagNames | undefined;
  readonly rules: EngineFlagRules;
}

/** A word that reads as a negative number: a value of a flag, never a flag. */
const NEGATIVE_NUMBER = /^-\d/;

/**
 * Whether a word is a flag (starts with `--` and names something; for a parser of whole names, also a single-dash name it lists),
 * a value (no dash, or a negative number where the parser takes whole names) or neither (a single-dash word, a bare `--`).
 */
const kindOf = (word: string, { known, rules }: Judge): 'flag' | 'value' | 'other' => {
  if (!word.startsWith('-')) {
    return 'value';
  }
  if (rules.exact && known?.flags.has(nameOf(word)) === true) {
    return 'flag';
  }
  if (rules.exact && NEGATIVE_NUMBER.test(word)) {
    return 'value';
  }
  return word.startsWith('--') && word.length > MIN_ABBREVIATION ? 'flag' : 'other';
};

/** The flags of the parser a name stands for: itself, else (for a parser that takes abbreviations) what it abbreviates. */
const namedBy = (name: string, { known, rules }: Judge): readonly string[] => {
  if (known === undefined || known.flags.has(name)) {
    return known === undefined ? [] : [name];
  }
  return rules.exact ? [] : [...known.flags.keys()].filter((one) => one.startsWith(name));
};

/**
 * ComfyUI's rules: `launch.py`'s own for the managed flags (the exact flag, its pattern, any prefix of it), the same for the
 * studio's, and an argparse that takes any unambiguous abbreviation.
 */
const COMFY_FLAG_RULES: EngineFlagRules = {
  exact: false,
  refused: (lower, known) => {
    if (MANAGED_ENGINE_FLAG_PATTERN.test(lower)) {
      return 'managed';
    }
    for (const [refused, reason] of REFUSED) {
      // a managed flag is refused by any prefix (the launcher's rule); a studio one by a prefix no flag of the engine is by that name
      const abbreviated =
        lower.length > MIN_ABBREVIATION &&
        refused.startsWith(lower) &&
        (reason === 'managed' || known?.flags.has(lower) !== true);
      if (lower === refused || abbreviated) {
        return reason;
      }
    }
    return undefined;
  },
};

/**
 * Why the studio would not pass a flag name, or `undefined`: the rules' own refusals first and, when the engine's names are known,
 * a name the parser would not take.
 */
const flagRefusal = (name: string, judge: Judge): EngineFlagReason | undefined => {
  const refused = judge.rules.refused(name.toLowerCase(), judge.known);
  if (refused !== undefined) {
    return refused;
  }
  return judge.known === undefined || namedBy(name, judge).length === 1 ? undefined : 'unknown';
};

/** Whether the parser would stop on these values of a flag: too few, too many, or not the number it reads. */
const valuesRefused = (word: string, values: readonly string[], spec: EngineFlagSpec): boolean => {
  const inline = word.includes('=') ? [word.slice(word.indexOf('=') + 1)] : [];
  const given = [...inline, ...values];
  if (
    (inline.length > 0 && values.length > 0) ||
    given.length < spec.min ||
    given.length > spec.max
  ) {
    return true;
  }
  const number = spec.number === undefined ? undefined : NUMBERS[spec.number];
  return number !== undefined && given.some((value) => !number.test(value));
};

/** One word with the values after it (a value with no flag before it stands alone). */
interface WordRun {
  readonly word: string;
  readonly values: readonly string[];
}

/** Splits the words into each word with the values after it. */
const runsOf = (words: readonly string[], judge: Judge): WordRun[] => {
  const runs: { word: string; values: string[] }[] = [];
  for (const word of words) {
    const last = runs.at(-1);
    if (
      kindOf(word, judge) === 'value' &&
      last !== undefined &&
      kindOf(last.word, judge) === 'flag'
    ) {
      last.values.push(word);
    } else {
      runs.push({ word, values: [] });
    }
  }
  return runs;
};

/** The exclusive groups the studio's own flags already take: group to flag. */
const ownGroups = (known: EngineFlagNames | undefined): Map<string, string> => {
  const taken = new Map<string, string>();
  for (const flag of known?.own ?? []) {
    const group = known?.flags.get(flag)?.group;
    if (group !== undefined) {
      taken.set(group, flag);
    }
  }
  return taken;
};

/** Why the parser would stop on a run of a flag it knows: its values, or a flag of its exclusive group already given (a run that passes joins `taken`). */
const parserRefusal = (
  run: WordRun,
  judge: Judge,
  taken: Map<string, string>,
): EngineFlagRefusal | undefined => {
  const name = namedBy(nameOf(run.word), judge)[0];
  const spec = name === undefined ? undefined : judge.known?.flags.get(name);
  if (name === undefined || spec === undefined) {
    return undefined;
  }
  if (valuesRefused(run.word, run.values, spec)) {
    return { flag: run.word, reason: 'bad-value' };
  }
  const other = spec.group === undefined ? undefined : taken.get(spec.group);
  if (other !== undefined && other !== name) {
    return { flag: run.word, reason: 'conflict', with: other };
  }
  if (spec.group !== undefined) {
    taken.set(spec.group, name);
  }
  return undefined;
};

/** Every run of `words` with why the studio would not pass it: a flag is judged beside the studio's own and the flags before it that passed. */
const judgedRuns = (
  words: readonly string[],
  judge: Judge,
): (WordRun & { readonly refusal: EngineFlagRefusal | undefined })[] => {
  const taken = ownGroups(judge.known);
  return runsOf(words, judge).map((run) => {
    if (kindOf(run.word, judge) !== 'flag') {
      return { ...run, refusal: { flag: run.word, reason: 'not-a-flag' } };
    }
    const reason = flagRefusal(nameOf(run.word), judge);
    return {
      ...run,
      refusal: reason === undefined ? parserRefusal(run, judge, taken) : { flag: run.word, reason },
    };
  });
};

/**
 * `words` (the studio's own flags with their values) less every flag of an exclusive group a flag of `beside` takes, with its values:
 * the user's chosen mode of a group wins over a studio default of it, so the parser never meets two. Unchanged when the engine's
 * names are not known.
 */
export const flagsBeside = (
  words: readonly string[],
  beside: readonly string[],
  known: EngineFlagNames | undefined,
): readonly string[] => {
  if (known === undefined) {
    return words;
  }
  const judge: Judge = { known, rules: COMFY_FLAG_RULES };
  const groupOf = (word: string): string | undefined => {
    const name = kindOf(word, judge) === 'flag' ? namedBy(nameOf(word), judge)[0] : undefined;
    return name === undefined ? undefined : known.flags.get(name)?.group;
  };
  const taken = new Set(beside.map(groupOf).filter((group) => group !== undefined));
  return runsOf(words, judge).flatMap((run) => {
    const group = groupOf(run.word);
    return group !== undefined && taken.has(group) ? [] : [run.word, ...run.values];
  });
};

/**
 * The first word of `words` the studio refuses, or `undefined` when all may pass. A value (a word with no dash) belongs to the flag
 * before it; one with no flag before it is refused as `not-a-flag`. `rules` are the engine's (ComfyUI's by default).
 */
export const refuseEngineFlags = (
  words: readonly string[],
  known: EngineFlagNames | undefined,
  rules: EngineFlagRules = COMFY_FLAG_RULES,
): EngineFlagRefusal | undefined =>
  judgedRuns(words, { known, rules }).find((run) => run.refusal)?.refusal;

/** The flags with their values that the engine will be started with, and the flags left out. */
export interface UsableEngineFlags {
  /** The words to pass, in order. */
  readonly kept: readonly string[];
  /** The flag words left out, each with the values after it. */
  readonly dropped: readonly string[];
}

/**
 * What of stored `words` this engine can be started with: a flag the studio or the engine's parser refuses (an update may have
 * removed it, or this install passes a flag of its group) is left out together with its values, so no stored word the parser can be
 * read for keeps the engine from starting.
 */
export const usableEngineFlags = (
  words: readonly string[],
  known: EngineFlagNames | undefined,
  rules: EngineFlagRules = COMFY_FLAG_RULES,
): UsableEngineFlags => {
  const kept: string[] = [];
  const dropped: string[] = [];
  const judge = { known, rules };
  for (const run of judgedRuns(words, judge)) {
    if (run.refusal === undefined) {
      kept.push(run.word, ...run.values);
    } else if (kindOf(run.word, judge) !== 'value') {
      dropped.push(run.word);
    }
  }
  return { kept, dropped };
};
