/**
 * The style ratchet (stylelint rule `onart/spacing-ratchet`): a widget's or feature's style does not set `padding`, `margin` or
 * `inset` itself; the geometry of a page comes from `shared/ui` and the layout mixins. The places that still do are counted per
 * file in `spacing-baseline.json` (path from the repo root → number of declarations) and the list only shrinks: a file that is
 * not in it, or one with a higher count, fails; a lower count passes and says how to rewrite the baseline. The rule never
 * writes the tree: `scripts/checks/spacing-baseline.ts --write` does, and only downwards.
 *
 * Counted: every line that declares `padding`, `margin` or `inset` (any side or axis) in a `.vue` style block or a `.sass` file
 * under `apps/web/src/widgets` or `apps/web/src/features`, less the resets that set no space (`0`, or a CSS-wide keyword). The
 * text is scanned, not the parsed tree: the sass parser drops a declaration inside a mixin's block (`+container-below(…)`).
 */
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import stylelint from 'stylelint';

import type { PostcssResult } from 'stylelint';

/** The rule's name in `stylelint.config.js`. */
const RULE_NAME = 'onart/spacing-ratchet';

/** Where the baseline lives, from the repo root. */
export const BASELINE_PATH = 'scripts/checks/spacing-baseline.json';

/** The repo (or worktree) root: the plugin sits in `scripts/checks`. */
export const REPO_ROOT = join(import.meta.dirname, '..', '..');

/** Declared counts by file, as `spacing-baseline.json` holds them. */
export type Baseline = Readonly<Record<string, number>>;

/** The command that rewrites the baseline to today's lower counts. */
const REWRITE_COMMAND = 'node scripts/checks/spacing-baseline.ts --write';

const SCOPE = /^apps\/web\/src\/(?:widgets|features)\/.+\.(?:vue|sass)$/;
const DECLARATION = /^\s*(?:padding|margin|inset)(?:-[a-z-]+)?:\s*(.*?)\s*(?:\/\/.*)?$/;
const STYLE_BLOCK = /<style\b[^>]*>([\s\S]*?)<\/style>/g;
const CSS_WIDE = /^(?:initial|unset|inherit|revert)$/;

/** Whether the ratchet reads the file at `path` (from the repo root, `/`-separated). */
export const inScope = (path: string): boolean => SCOPE.test(path);

/** Whether a value only resets: zeros, or one CSS-wide keyword. */
const resets = (value: string): boolean => {
  const words = value.split(/\s+/);
  return (
    words.every((word) => word === '0') || (words.length === 1 && CSS_WIDE.test(words[0] ?? ''))
  );
};

/** The style text of a file: a component's style blocks, or a whole `.sass` file. */
const styleText = (file: string, source: string): string =>
  file.endsWith('.vue')
    ? [...source.matchAll(STYLE_BLOCK)].map((block) => block[1] ?? '').join('\n')
    : source;

/** How many declarations of `source` (the text of `file`) set spacing. */
export const countSpacing = (file: string, source: string): number =>
  styleText(file, source)
    .split('\n')
    .filter((line) => {
      const value = DECLARATION.exec(line)?.[1];
      return value !== undefined && !resets(value);
    }).length;

/** Where `file` stands against `baseline`: `new` or `higher` fail; `lower` passes and asks for a rewrite; `same` is quiet. */
export const standing = (
  count: number,
  baseline: Baseline,
  file: string,
): 'new' | 'higher' | 'lower' | 'same' => {
  const allowed = baseline[file];
  if (allowed === undefined) return count === 0 ? 'same' : 'new';
  if (count > allowed) return 'higher';
  return count < allowed ? 'lower' : 'same';
};

const messages = stylelint.utils.ruleMessages(RULE_NAME, {
  fresh: (count: number) =>
    `This file sets padding, margin or inset ${String(count)} time(s) and is not in the spacing baseline: spacing comes from shared/ui and the layout mixins (c-page, +cell-row), never from a widget.`,
  higher: (count: number, allowed: number) =>
    `This file sets padding, margin or inset ${String(count)} times; the baseline allows ${String(allowed)}. The list only shrinks: use the layer, not a new declaration.`,
});

let fileBaseline: Baseline | undefined;
/** The baseline file, read once per process. */
const readBaseline = (): Baseline => {
  fileBaseline ??= JSON.parse(readFileSync(join(REPO_ROOT, BASELINE_PATH), 'utf8')) as Baseline;
  return fileBaseline;
};

const checked = new WeakSet<object>();
let told = false;

/** Tells that a file's count fell, with the command that records it (once per run). */
const tellLower = (file: string, count: number, allowed: number): void => {
  process.stderr.write(
    `${RULE_NAME}: ${file} sets spacing ${String(count)} time(s), baseline ${String(allowed)}.${told ? '' : ` Lower the baseline: ${REWRITE_COMMAND}`}\n`,
  );
  told = true;
};

/** What to report for `file` with `count` declarations against `baseline`; undefined when it passes (a lower count says so on stderr). */
const judge = (file: string, count: number, baseline: Baseline): string | undefined => {
  const state = standing(count, baseline, file);
  const allowed = baseline[file] ?? 0;
  if (state === 'lower') tellLower(file, count, allowed);
  if (state === 'new') return messages.fresh(count);
  return state === 'higher' ? messages.higher(count, allowed) : undefined;
};

/** The rule's secondary option. */
interface Options {
  /** Replaces the baseline file (tests). */
  readonly baseline?: Baseline;
}

const rule: stylelint.Rule = (_primary, secondary: Options | undefined) => {
  return (_root, result: PostcssResult) => {
    // a `.vue` file is a document of style blocks and every rule is called once per block: the count is the file's
    if (checked.has(result)) return;
    checked.add(result);
    const input = result.root.source?.input;
    if (input?.file === undefined) return;
    const file = relative(REPO_ROOT, input.file).replaceAll('\\', '/');
    if (!inScope(file)) return;
    const message = judge(
      file,
      countSpacing(file, input.css),
      secondary?.baseline ?? readBaseline(),
    );
    if (message === undefined) return;
    stylelint.utils.report({
      result,
      ruleName: RULE_NAME,
      message,
      node: result.root.first ?? result.root,
    });
  };
};

rule.ruleName = RULE_NAME;
rule.messages = messages;

/** The stylelint plugin: register it in `plugins` and switch the rule on. Secondary option `baseline` replaces the file (tests). */
// fallow-ignore-next-line unused-export
export default stylelint.createPlugin(RULE_NAME, rule);
