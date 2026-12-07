import { makeReadOncePerFile, runLlamaHelp } from './llama-build.ts';

import type { RunLlamaVersion } from './llama-build.ts';
import type { EngineFlagNames, EngineFlagRules, EngineFlagSpec } from '../comfy/engine-flags.ts';

/**
 * The extra start flags of the helper (`llm.flags`): what llama-server's own `--help` lists, and which of its words the studio keeps
 * for itself. llama.cpp's parser takes whole names only, in a long and a short form that the help prints together.
 */

/**
 * The words the studio sets itself (`buildLlamaArgs`) or depends on being absent: the model and its projector, the address and port,
 * the alias, the context, the layers and the device, the slots, the key and TLS, and the downloads from Hugging Face (never on C:).
 * Each is refused under every alias the installed llama-server's help prints beside it.
 */
const OWN_WORDS: ReadonlySet<string> = new Set(
  `
  -m --model -mm --mmproj --no-mmproj --mmproj-auto --no-mmproj-auto --mmproj-offload --no-mmproj-offload -a --alias
  --jinja --no-jinja --host --port -c --ctx-size --reasoning --webui --no-webui --slots --no-slots -np --parallel
  --slot-save-path -ngl --gpu-layers --n-gpu-layers --fit --no-fit -dev --device --api-key --api-key-file
  --ssl-key-file --ssl-cert-file -hf -hfr --hf-repo -hff --hf-file -hfv --hf-repo-v --hf-file-v -hft --hf-token -mu
  --model-url -dr --docker-repo -mmu --mmproj-url -hfd -hfrd --hf-repo-draft --spec-draft-hf
  `
    .trim()
    .split(/\s+/),
);

/** The words that make llama-server print and exit, or ask the process for something the studio does not wait for. */
const ENDING_WORDS: ReadonlySet<string> = new Set([
  '-h',
  '--help',
  '--usage',
  '--version',
  '--license',
  '--list-devices',
  '-cl',
  '--cache-list',
  '--completion-bash',
]);

/** The rules of llama-server's parser: whole names, and the studio's words refused under every alias. */
export const LLAMA_FLAG_RULES: EngineFlagRules = {
  exact: true,
  refused: (lower, known) => {
    const aliases = known?.flags.get(lower)?.aliases ?? [lower];
    return aliases.some((name) => OWN_WORDS.has(name) || ENDING_WORDS.has(name))
      ? 'studio'
      : undefined;
  },
};

/** A line of the help that starts an option: a dash and a name, not a section's rule of dashes. */
const OPTION_LINE = /^-{1,2}[^\s-]/;
/** A name at the start of what is left of a line, and what follows it. */
const NAME_FIRST = /^\s*(-{1,2}[^\s,]+)(.*)$/;
const NEGATABLE = /^--\[no-\](.+)$/;
/** One value of an option as the help writes it: `N`, `[on|off|auto]`, `<tensor name pattern>=<buffer type>,...` (a `<…>` may hold blanks). */
const VALUE = /(?:<[^>]*>|[^\s<])+/g;

/**
 * The names an option's line starts with (parted by commas; a `--[no-]x` stands for `--x` and `--no-x`) and what is left of the line
 * after the last of them.
 */
const namesOf = (line: string): { names: string[]; rest: string } => {
  const names: string[] = [];
  let rest = line;
  for (;;) {
    const found = NAME_FIRST.exec(rest);
    if (found?.[1] === undefined) {
      break;
    }
    const negatable = NEGATABLE.exec(found[1])?.[1];
    names.push(...(negatable === undefined ? [found[1]] : [`--${negatable}`, `--no-${negatable}`]));
    rest = found[2] ?? '';
    if (!rest.trimStart().startsWith(',')) {
      break;
    }
    rest = rest.trimStart().slice(1);
  }
  return { names, rest };
};

/**
 * What a line of the help says of one option: every name and how many values follow it. A hint follows its name after one blank
 * and ends at the first run of two spaces, where the description starts; two blanks (or the line's end) mean no hint.
 */
const specOf = (line: string): [readonly string[], EngineFlagSpec] | undefined => {
  const { names, rest } = namesOf(line);
  if (names.length === 0) {
    return undefined;
  }
  const hint = (/^ (\S.*?)(?:\s{2,}|$)/.exec(rest)?.[1] ?? '').match(VALUE) ?? [];
  const optional = hint.length === 1 && hint[0].startsWith('[');
  const count = optional ? { min: 0, max: 1 } : { min: hint.length, max: hint.length };
  return [names, { ...count, aliases: names }];
};

/**
 * The options llama-server's `--help` lists, as the parser's names: each name of an option (its short and long forms, the
 * negated `--no-…` of a `--[no-]…`) with the number of values that follow it (none, one, several, or one that may be left out
 * when the help writes it in brackets). `undefined` when the text lists no option (a print that is no help).
 */
export const parseLlamaHelp = (help: string): EngineFlagNames | undefined => {
  const flags = new Map<string, EngineFlagSpec>();
  for (const line of help.split(/\r?\n/)) {
    if (!OPTION_LINE.test(line)) {
      continue;
    }
    const found = specOf(line);
    for (const name of found?.[0] ?? []) {
      flags.set(name.toLowerCase(), found?.[1] ?? { min: 0, max: 0 });
    }
  }
  return flags.size === 0 ? undefined : { flags, own: [] };
};

/** What {@link makeLlamaFlagReader} is built from. */
export interface LlamaFlagOptions {
  /** `llama-server.exe`. */
  readonly exe: string;
  /** Runs `--help`; the real one by default. */
  readonly run?: RunLlamaVersion;
}

/**
 * Reads the names llama-server at `exe` takes: `--help` runs once per identity of the file (its size and time), so a replaced
 * engine is read again and nothing else is. Never rejects; a missing exe or a print that lists nothing is `undefined`.
 */
export function makeLlamaFlagReader(
  options: LlamaFlagOptions,
): () => Promise<EngineFlagNames | undefined> {
  const run = options.run ?? runLlamaHelp;
  return makeReadOncePerFile(options.exe, async (exe) => parseLlamaHelp(await run(exe)));
}
