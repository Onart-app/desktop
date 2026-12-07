import { LLAMA_UPDATE_STEP_IDS, PRODUCT_NAME } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';

import {
  BLANK,
  downloadButton,
  finishedView,
  installFailed,
  mayAct,
  metaFor,
  reportOf,
  runLine,
} from './environment-view.ts';
import { failureWordsOf } from './failure-words.ts';
import { countOf } from './readiness.ts';

import type { EnvironmentStatus, LlamaEngine, LlamaUpdateStepId } from '@onart/contracts';
import type {
  EnvironmentButton,
  EnvironmentView,
  RunLine,
  ViewContext,
} from './environment-view.ts';
import type { VersionMark } from '../../shared/lib/index.ts';

/**
 * What llama.cpp's row of the engine block says, as plain data (`llamaView`): the same view as ComfyUI's row (`EnvironmentView`: the
 * state, the hero's lines, the bar, the button, the failure in words), so one set of components draws both engines, and the row's own
 * words beside it.
 */
export interface LlamaView extends EnvironmentView {
  /** The build as llama.cpp names it (`b12327`) while a server is there and its build was read. */
  version: string | null;
  /** What the row says in the version's place: «Не встановлено», «Встановлено», what moves, a step. */
  words: string | null;
  /** The words' tooltip: why a server the studio did not read is left as it is. */
  wordsHint: string | null;
}

const isKnownStep = (id: string): id is LlamaUpdateStepId =>
  (LLAMA_UPDATE_STEP_IDS as readonly string[]).includes(id);

/** The heading of a step, which is also its word on the progress line; «Крок» for an id this app does not know (a newer studio added one). */
const stepLabel = (id: string): string =>
  isKnownStep(id)
    ? id === 'check'
      ? words().steps.preflight
      : words().llamaSteps[id]
    : words().steps.unknown;

const words = () => w().web.entities.environment;

const build = (number: number): string => `b${String(number)}`;

/** The progress line of a running update: the step's word and the bytes of the pinned zips; the step's count and the latest note are its tooltip. */
const runningLine = (llama: Supply<'updating'>): RunLine =>
  runLine(stepLabel(llama.step), llama.bytes, [
    llama.index === 0 ? null : words().run.stepOf(countOf(llama.index, llama.total)),
    llama.note,
  ]);

/** The row's own words, with their defaults. */
const rowOf = (
  view: EnvironmentView,
  own: Partial<Omit<LlamaView, keyof EnvironmentView>>,
): LlamaView => ({
  ...view,
  version: null,
  words: null,
  wordsHint: null,
  ...own,
});

/** What each state's row is drawn with: the device's facts, and the layout with the device's facts added. */
interface Kit {
  readonly ctx: ViewContext;
  /** This device may press the engine's acts. */
  readonly may: boolean;
  /** …and nothing waits. */
  readonly free: boolean;
  readonly act: (button: Omit<EnvironmentButton, 'primary'>) => EnvironmentView['action'];
  readonly done: (layout: Partial<EnvironmentView>) => EnvironmentView;
}

const kitOf = (ctx: ViewContext): Kit => {
  const may = mayAct(ctx);
  return {
    ctx,
    may,
    free: may && !ctx.busy,
    // an update is the white button; a download and a retry stand quiet beside their row
    act: (button) =>
      ctx.phone && ctx.door === undefined ? null : { ...button, primary: button.kind === 'sync' },
    done: (layout) => finishedView({ ...BLANK, ...layout }, ctx),
  };
};

type Supply<S extends LlamaEngine['state']> = Extract<LlamaEngine, { state: S }>;

/** No server: «Не встановлено», and the download with its size when the app ships a build. */
const notSupplied = (llama: Supply<'not-supplied'>, kit: Kit): LlamaView => {
  const { meta, action } = downloadButton(kit.ctx, kit.act, kit.ctx.download?.llama);
  return rowOf(
    kit.done({
      title: w().web.shared.lib.engineWords.notInstalled,
      meta,
      action: llama.pinned === undefined ? null : action,
      enabled: kit.free,
    }),
    { words: w().web.shared.lib.engineWords.notInstalled },
  );
};

/** The row's words beside the version: «Встановлено» for a server not read, what moves for an update. */
const suppliedWords = (llama: Supply<'supplied'>, update: boolean): string | null => {
  if (llama.build === undefined) {
    return w().common.installed;
  }
  return update && llama.pinned !== undefined ? `→ ${build(llama.pinned)}` : null;
};

/** A server there: its build with the check, or the white update; one it did not read is left as it is. */
const supplied = (llama: Supply<'supplied'>, kit: Kit): LlamaView => {
  const own = llama.build === undefined;
  const update = llama.update && llama.pinned !== undefined;
  return rowOf(
    kit.done({
      state: update ? 'needs-sync' : 'installed',
      hero: false,
      latest: !own && !update,
      // what moves is said beside the version once; the line stands only to say why the button waits
      meta: update ? metaFor(kit.ctx, null) : null,
      action: update
        ? kit.act({ kind: 'sync', label: w().web.shared.lib.engineWords.updateEngine })
        : null,
      enabled: update && kit.free,
    }),
    {
      version: llama.build === undefined ? null : build(llama.build),
      words: suppliedWords(llama, update),
      wordsHint: own ? w().web.shared.lib.engineWords.llamaOwn : null,
    },
  );
};

/** A run going: the progress line under the row (the step's word, the bytes of the zips) and «Зупинити». */
const updating = (llama: Supply<'updating'>, kit: Kit): LlamaView =>
  rowOf(
    kit.done({
      state: 'installing',
      run: runningLine(llama),
      stop: kit.may,
    }),
    {
      // the memory window's line says it; the engine rows leave it out while the progress line says what runs
      words: llama.from === undefined ? words().installing : words().updating,
      version: llama.from === undefined ? null : build(llama.from),
    },
  );

/** The last run failed: the typed reason in words, «Повторити», the build still in use. */
const failed = (llama: Supply<'failed'>, kit: Kit): LlamaView => {
  const failure = failureWordsOf(llama.failure);
  const title = llama.retry === 'install' ? installFailed() : words().updateFailed;
  return rowOf(
    kit.done({
      state: 'failed',
      title,
      hint: llama.reason,
      // the typed reason words the failure; `other` keeps the studio's own line on the screen
      reason: failure?.why == null ? llama.reason : null,
      failure,
      meta: metaFor(kit.ctx, null),
      action: kit.act({ kind: 'retry', label: words().retry }),
      enabled: kit.free,
      copy: !kit.ctx.phone,
    }),
    { words: title, version: llama.build === undefined ? null : build(llama.build) },
  );
};

/**
 * The row of llama.cpp for the studio's reading of llama-server, in every state of ComfyUI's row: not there (the download), there with
 * the build and its mark or an update (what moves, the white button), running (the bar, the step, «Зупинити»), failed (the typed reason,
 * «Повторити»). A server whose build was not read stands as it is, with no button. Null while the studio has not said (an older studio,
 * a status not read).
 */
export function llamaView(llama: LlamaEngine | undefined, ctx: ViewContext): LlamaView | null {
  if (llama === undefined) {
    return null;
  }
  const kit = kitOf(ctx);
  switch (llama.state) {
    case 'not-supplied':
      return notSupplied(llama, kit);
    case 'supplied':
      return supplied(llama, kit);
    case 'updating':
      return updating(llama, kit);
    case 'failed':
      return failed(llama, kit);
  }
}

/**
 * The text «Копіювати звіт» puts on the clipboard for a failed llama.cpp download or update: plain English lines an agent or a bug
 * report can use (the step with its position, the typed kind and its way out, the studio's own reason).
 */
function llamaReportOf(llama: Extract<LlamaEngine, { state: 'failed' }>): string {
  const lines = [`${PRODUCT_NAME}: the llama.cpp download or update failed`];
  const at =
    llama.step === undefined ? -1 : LLAMA_UPDATE_STEP_IDS.findIndex((id) => id === llama.step);
  if (llama.step !== undefined) {
    lines.push(
      at < 0
        ? `step: ${llama.step}`
        : `step: ${llama.step} (${String(at + 1)} of ${String(LLAMA_UPDATE_STEP_IDS.length)})`,
    );
  }
  lines.push(
    `kind: ${llama.failure.kind}`,
    `way out: ${llama.failure.way}`,
    `reason: ${llama.reason}`,
  );
  return lines.join('\n');
}

/** The report of the failed run of one engine (ComfyUI's install or llama.cpp's update), or undefined when it did not fail. */
export const failureReportOf = (
  status: EnvironmentStatus | undefined,
  engine: 'comfy' | 'llama',
): string | undefined => {
  if (engine === 'llama') {
    return status?.llama?.state === 'failed' ? llamaReportOf(status.llama) : undefined;
  }
  return status?.state === 'failed' ? reportOf(status) : undefined;
};

/** What the memory window's «Language» row says of llama.cpp: the build, the word in its place and the mark by the build. */
export interface LlamaLine {
  /** The build as llama.cpp names it (`b12327`); null while none is read. */
  version: string | null;
  /** A state in words (first letter lower, it follows the name on one line): not installed, updating, failed; null for a build that stands as it is. */
  word: string | null;
  /** The check for the latest build, the update glyph while a newer one waits; null for neither. */
  mark: VersionMark | null;
  /** What the word means as a tooltip (a server the studio did not read is left as it is); null for none. */
  hint: string | null;
}

/** The facts `llamaView` gives that do not depend on the device: the same build, words and mark as the settings' row, none before the studio has said. */
export function llamaLineOf(llama: LlamaEngine | undefined): LlamaLine | null {
  const view = llamaView(llama, { phone: false, busy: false, hardware: null });
  if (view === null || llama === undefined) {
    return null;
  }
  // a build that is read and has a newer one speaks by the mark; the settings' «→ b12327» belongs to its button
  const word = llama.state === 'supplied' && llama.build !== undefined ? null : view.words;
  return {
    version: view.version,
    word: word === null ? null : word.charAt(0).toLowerCase() + word.slice(1),
    mark: view.latest ? 'latest' : view.state === 'needs-sync' ? 'update' : null,
    hint: view.wordsHint,
  };
}
