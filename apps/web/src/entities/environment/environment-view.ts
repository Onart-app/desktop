import { INSTALL_STEP_IDS, PRODUCT_NAME, queueHasWork } from '@onart/contracts';

import {
  engineMissing,
  formatFileSize,
  formatGb,
  formatPercent,
  formatProgress,
  percentOfBytes,
} from '../../shared/lib/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { failureWordsOf } from './failure-words.ts';
import { countOf, engineReadiness, readinessText } from './readiness.ts';

import type { DoorState, VersionMark } from '../../shared/lib/index.ts';
import type { FailureWords } from './failure-words.ts';
import type { HardwareBanner } from './hardware.ts';
import type {
  EngineDownloads,
  EngineState,
  EnvironmentStatus,
  InstallBytes,
  InstallStepId,
  QueueStatus,
} from '@onart/contracts';

/** The step headings, by id (exhaustive over the contract's ids, so a new step cannot go unlabeled). */
export const STEP_LABELS: Readonly<Record<InstallStepId, string>> = {
  get preflight() {
    return words().steps.preflight;
  },
  get resources() {
    return words().steps.resources(PRODUCT_NAME);
  },
  get checkout() {
    return words().steps.checkout;
  },
  get python() {
    return words().steps.python;
  },
  get venv() {
    return words().steps.venv;
  },
  get lock() {
    return words().steps.lock;
  },
  get packages() {
    return words().steps.packages;
  },
  get 'model-paths'() {
    return words().steps.modelPaths;
  },
  get torch() {
    return words().steps.torch;
  },
  get 'node-list'() {
    return words().steps.nodeList;
  },
  get record() {
    return words().steps.record;
  },
};

/** The title of an install that failed: the section's heading and the toast that tells it off screen. */
export const installFailed = (): string => words().installFailed;

const words = () => w().web.entities.environment;

const isKnownStep = (id: string): id is InstallStepId => Object.hasOwn(STEP_LABELS, id);

/** The heading of step `id`; «Крок» for an id this app does not know. */
export function stepLabel(id: string): string {
  return isKnownStep(id) ? STEP_LABELS[id] : words().steps.unknown;
}

/** uv's summary words as facts: `Installed` is «Встановлено». */
const UV_PHASES: Readonly<Record<string, string>> = {
  get Resolved() {
    return words().uvPhases.resolved;
  },
  get Prepared() {
    return w().common.downloaded;
  },
  get Installed() {
    return w().common.installed;
  },
  get Uninstalled() {
    return words().uvPhases.removed;
  },
  get Audited() {
    return words().uvPhases.audited;
  },
};

/** uv's latest summary as a fact (`Встановлено 93`; the step line above names the step), or null without one or for a phase we have no word for. */
export function uvFact(uv: { phase: string; count: number } | undefined): string | null {
  const word = uv === undefined ? undefined : UV_PHASES[uv.phase];
  return uv === undefined || word === undefined ? null : `${word} ${String(uv.count)}`;
}

/**
 * What an install's or update's progress line says, under the row of the engine that runs it: a bar (`value`; null while no total is
 * known: it runs indeterminate), the step's word (or the open file) on the left, the bytes done of the total and the percent on the
 * right, and what no longer stands on the line (the step's count and heading, uv's package count, the latest note) as its tooltip.
 */
export interface RunLine {
  value: number | null;
  label: string;
  figures: string[];
  hint: string | null;
}

/**
 * The progress line of a run from the step's word, the bytes of the whole run so far (none until the studio has a total) and the
 * facts that go into the tooltip. The left side names the file that is open while one is (a long wait reads as work); the bytes are
 * never of one step.
 */
export function runLine(
  word: string,
  bytes: InstallBytes | undefined,
  hint: readonly (string | null | undefined)[],
): RunLine {
  const known = bytes !== undefined && bytes.total > 0;
  const open = bytes?.open;
  const done = known ? Math.min(bytes.done, bytes.total) : 0;
  return {
    value: known ? done / bytes.total : null,
    label:
      open === undefined
        ? word
        : words().run.file(
            w().web.entities.environment.llamaSteps.download,
            open.name,
            formatFileSize(open.size),
          ),
    figures: known
      ? [formatProgress(done, bytes.total), formatPercent(percentOfBytes(done, bytes.total))]
      : [],
    hint:
      hint.filter((part) => part !== null && part !== undefined && part !== '').join(' | ') || null,
  };
}

/** The word of each install step on the progress line: what the engine is doing, never the step's inner name. */
const STEP_WORDS: Readonly<Record<InstallStepId, () => string>> = {
  preflight: () => words().steps.preflight,
  resources: () => words().run.setup,
  checkout: () => words().llamaSteps.download,
  python: () => words().llamaSteps.download,
  venv: () => words().run.setup,
  lock: () => words().run.setup,
  packages: () => words().run.packages,
  'model-paths': () => words().run.setup,
  torch: () => words().steps.preflight,
  'node-list': () => words().steps.preflight,
  record: () => words().run.setup,
};

/** The progress line's word for a step; «Встановлення» for one this app does not know. */
const stepWord = (id: string): string =>
  isKnownStep(id) ? STEP_WORDS[id]() : words().installingBare;

/** One read-only cell of the installed layout. */
export interface EnvironmentCell {
  id: 'comfy' | 'packages';
  label: string;
  value: string;
  /** The value is a stand-in, read in the tertiary tone. */
  muted: boolean;
}

/** What the primary button does. */
export type EnvironmentAction = 'install' | 'retry' | 'sync';

/** The button at the end of an engine's row: its word (the size of a download), its look and, where the word is only a size, an icon and the words it stands for. */
export interface EnvironmentButton {
  kind: EnvironmentAction;
  label: string;
  /** The white button (an update); the others stand quiet beside their row. */
  primary: boolean;
  /** The glyph before the label (a download carries its size alone). */
  icon?: 'download';
  /** The tooltip and the accessible name, where the label alone does not say the act. */
  title?: string;
}

/**
 * The studio call an action makes. A retry makes the call the failed status names (`retry`: a sync when the install record
 * still stands, else an install); without that, an install. For llama.cpp the failed state of its own names the call.
 */
export function runFor(
  action: EnvironmentAction,
  status: EnvironmentStatus | undefined,
  engine: 'comfy' | 'llama' = 'comfy',
): 'install' | 'sync' {
  if (action !== 'retry') {
    return action;
  }
  if (engine === 'llama') {
    return (status?.llama?.state === 'failed' ? status.llama.retry : undefined) ?? 'install';
  }
  return (status?.state === 'failed' ? status.retry : undefined) ?? 'install';
}

/** What the section draws for one status, as plain data (`environmentView`). */
export interface EnvironmentView {
  state: EnvironmentStatus['state'];
  /** Nothing is installed (or it failed to install): no version, no flags; the row has its button and what stands under it. */
  hero: boolean;
  /** The row's state in words («Встановлення не вдалося»), where it has one. */
  title: string | null;
  /** The progress line under the row while the engine installs or updates; null otherwise. */
  run: RunLine | null;
  /** The raw words behind the failure (the studio's reason): a `title`, never text. */
  hint: string | null;
  /** Why the install failed, as the studio carried it: shown whole on the screen while no typed reason words it. */
  reason: string | null;
  /** The failure's typed reason and its way out in words; null when the studio named none. */
  failure: FailureWords | null;
  /** What the banner says; null while the card is not read yet or, in the form that stands only with something to say, for a good PC with nothing to do. */
  hardware: HardwareBanner | null;
  cells: EnvironmentCell[];
  /** The engine is what the app ships: the version row says so with an icon and has no button (the status family's check, «Остання версія»). */
  latest: boolean;
  /** The tertiary line above the button (13): what it installs, why it waits, where it works. */
  meta: string | null;
  /** What an update moves, said beside the version: «→ v0.45.0, пакети» (ComfyUI's needs-sync); null where nothing moves or none is known. */
  moves: string | null;
  action: EnvironmentButton | null;
  /** The button can be pressed (false while the queue is not empty, and on an engine with no update). */
  enabled: boolean;
  /** The × «Зупинити встановлення». */
  stop: boolean;
  /** The icon «Копіювати звіт». */
  copy: boolean;
  /** This PC (a device that is not it reads the facts only): the ways out may offer their acts. */
  pc: boolean;
  /** Why the button is disabled on a device that is not this PC (its right is off on the PC, `RIGHTS_WORDS.off`); null where it can press. */
  refused: string | null;
}

/** What the view depends on besides the status. */
export interface ViewContext {
  /** A phone shows the facts and no actions, unless `door` is given. */
  phone: boolean;
  /**
   * The door of the right «Налаштування» for a device that is not this PC: open, the phone presses the engine's acts as the PC does; shut, the
   * button stays disabled with the door's reason. Absent: a phone has no acts (the engine's folder and the report stay this PC's whatever it says).
   */
  door?: DoorState | undefined;
  /** Jobs run or wait: nothing may start. */
  busy: boolean;
  /** The hardware check (`bannerOf`); null while the hardware is not read yet or the banner has nothing to say. */
  hardware: HardwareBanner | null;
  /** The switch «Локальна генерація» (on when absent): off, an engine that is not installed is offered no download and says so. */
  local?: boolean;
  /** What each engine's download weighs, as the studio reports it from its pins (`status.download`); absent, the button says what it does and no size. */
  download?: EngineDownloads | undefined;
}

/** Whether this device may press the engine's acts: this PC, or a phone whose right is on. */
export const mayAct = (ctx: ViewContext): boolean => !ctx.phone || ctx.door?.open === true;

/** Whether jobs or helper calls run or wait (the server refuses an install, a sync or a move then). */
export const queueBusy = (queue: QueueStatus): boolean => queueHasWork(queue);

const LIVE_ENGINE = new Set<EngineState>(['starting', 'loading', 'ready', 'stopping']);

/** Whether an engine process runs or is on its way (the server refuses an install or sync then: stop it first). */
export const engineLive = (state: EngineState): boolean => LIVE_ENGINE.has(state);

/**
 * The progress line of an installing status: the step's word (or the open file) with the bytes of the whole install; the step's count
 * and heading, uv's package count and the latest note are its tooltip. Before the first step it says «Перевірка» with no bar.
 */
function installingRun(status: Extract<EnvironmentStatus, { state: 'installing' }>): RunLine {
  const first = status.index === 0;
  return runLine(first ? words().steps.preflight : stepWord(status.step), status.bytes, [
    first ? null : words().run.stepOf(countOf(status.index, status.total)),
    first ? null : stepLabel(status.step),
    uvFact(status.uv),
    status.note,
  ]);
}

export const BLANK: Omit<EnvironmentView, 'pc' | 'refused'> = {
  state: 'not-installed',
  hero: true,
  title: null,
  run: null,
  hint: null,
  reason: null,
  failure: null,
  hardware: null,
  cells: [],
  latest: false,
  meta: null,
  moves: null,
  action: null,
  enabled: true,
  stop: false,
  copy: false,
};

/** The line above a button that starts something: while jobs wait why it waits, else `fallback`; none on a device that cannot press it (the settings head says so). */
export const metaFor = (ctx: ViewContext, fallback: string | null): string | null =>
  !mayAct(ctx) ? null : ctx.busy ? words().busy : fallback;

/** The cells of an installed environment: «Пакети» only when they are behind the lock (a fact that needs no action is not drawn, ui-controls). */
function cellsOf(version: string, current: boolean): EnvironmentCell[] {
  const comfy: EnvironmentCell = { id: 'comfy', label: 'ComfyUI', value: version, muted: false };
  return current
    ? [comfy]
    : [
        comfy,
        { id: 'packages', label: STEP_LABELS.packages, value: words().outdated, muted: false },
      ];
}

/** What an update of this ComfyUI moves, in words: the version it brings, the packages behind the lock, the node packs; null when the studio named none. */
function movesOf(status: Extract<EnvironmentStatus, { state: 'needs-sync' }>): string | null {
  const parts = (status.which ?? []).map((part) => {
    switch (part) {
      case 'comfyui':
        return status.to === undefined ? 'ComfyUI' : `→ ${status.to}`;
      case 'packages':
        return words().parts.packages;
      case 'pack':
        return words().parts.pack;
    }
  });
  return parts.length === 0 ? null : parts.join(', ');
}

/**
 * The download button of an engine that is not installed, its size as the label: a row's own button. A PC that cannot generate locally, or whose switch
 * «Локальна генерація» is off, is offered no install (the studio draws there through the servers, the hardware block's act): neither.
 */
export function downloadButton(
  ctx: ViewContext,
  act: (button: Omit<EnvironmentButton, 'primary'>) => EnvironmentView['action'],
  bytes: number | undefined,
): Pick<EnvironmentView, 'meta' | 'action'> {
  if (ctx.hardware?.tier === 'none' || ctx.local === false) {
    return { meta: null, action: null };
  }
  return {
    meta: metaFor(ctx, null),
    action: act({
      kind: 'install',
      // the size the pins state; with none the button says its act in words
      label: bytes === undefined ? w().common.engineDownload : formatGb(bytes),
      ...(bytes === undefined ? {} : { icon: 'download' as const }),
      title: w().common.engineDownload,
    }),
  };
}

/** The view of one status, but for `pc`. */
function layoutOf(
  status: EnvironmentStatus,
  ctx: ViewContext,
): Omit<EnvironmentView, 'pc' | 'refused'> {
  // an update is the white button; a download and a retry stand quiet beside their row
  const act = (button: Omit<EnvironmentButton, 'primary'>): EnvironmentView['action'] =>
    ctx.phone && ctx.door === undefined ? null : { ...button, primary: button.kind === 'sync' };
  const may = mayAct(ctx);
  const free = may && !ctx.busy;
  switch (status.state) {
    case 'not-installed':
      return {
        ...BLANK,
        title:
          ctx.local === false ? words().localOff : w().web.shared.lib.engineWords.engineMissing,
        hardware: ctx.hardware,
        ...downloadButton(ctx, act, ctx.download?.comfy),
        enabled: free,
      };
    case 'installing':
      return {
        ...BLANK,
        state: 'installing',
        run: installingRun(status),
        stop: may,
      };
    case 'failed': {
      const failure = failureWordsOf(status.failure);
      return {
        ...BLANK,
        state: 'failed',
        title: installFailed(),
        hint: status.reason,
        // the typed reason words the failure; `other` and an older studio's status keep the studio's own line on the screen
        reason: failure?.why == null ? status.reason : null,
        failure,
        meta: metaFor(ctx, null),
        hardware: ctx.hardware,
        action: act({ kind: 'retry', label: words().retry }),
        enabled: free,
        copy: !ctx.phone,
      };
    }
    case 'installed':
      return {
        ...BLANK,
        state: 'installed',
        hero: false,
        hardware: ctx.hardware,
        cells: cellsOf(status.version, true),
        latest: versionMarkOf(status) === 'latest',
        action: null,
        enabled: false,
      };
    case 'needs-sync':
      return {
        ...BLANK,
        state: 'needs-sync',
        hero: false,
        hardware: ctx.hardware,
        cells: cellsOf(status.version, false),
        meta: metaFor(ctx, words().framesDiffer),
        moves: movesOf(status),
        action: act({ kind: 'sync', label: w().web.shared.lib.engineWords.updateEngine }),
        enabled: free,
      };
  }
}

/**
 * ComfyUI's row in «Локальний рушій» and in the first-run window for a status: its own button (the download with its size, «Зупинити»
 * while it installs, «Повторити» after a failure, the white «Оновити рушій»), the progress line under it while it installs (one bar,
 * the step's word on the left, the bytes of the whole install and the percent on the right), a failure's typed reason and way out, the
 * cells when it is installed, the hardware check's lines and what the user can press. A phone gets the same facts and no actions (`pc` is false).
 */
export function environmentView(status: EnvironmentStatus, ctx: ViewContext): EnvironmentView {
  return finishedView(layoutOf(status, ctx), ctx);
}

/** A layout with the device's facts added: this PC or not, and the reason a button is refused while another device's right is off. */
export function finishedView(
  layout: Omit<EnvironmentView, 'pc' | 'refused'>,
  ctx: ViewContext,
): EnvironmentView {
  return {
    ...layout,
    pc: !ctx.phone,
    refused: ctx.phone && ctx.door?.open === false ? (ctx.door.reason ?? null) : null,
  };
}

/** Whether the gear carries its dot: nothing installed, the last install failed, or the packages are behind. */
export const needsAttention = (status: EnvironmentStatus): boolean =>
  engineMissing(status) || status.state === 'needs-sync';

/**
 * The status line's engine slot: {@link ENGINE_MISSING} (also after a failed install: it says why Generate
 * refuses), «Встановлення 4 з 10»; null when there is nothing to say. The words are the readiness view's.
 */
export function statusNote(status: EnvironmentStatus): string | null {
  return readinessText(engineReadiness(status));
}

/**
 * The text «Копіювати звіт» puts on the clipboard for a failed install: plain English lines an agent or a
 * bug report can use (the state, the step with its position, the typed kind and its way out, the studio's own reason).
 */
export function reportOf(status: Extract<EnvironmentStatus, { state: 'failed' }>): string {
  const at =
    status.step === undefined ? -1 : INSTALL_STEP_IDS.findIndex((id) => id === status.step);
  const lines = [`${PRODUCT_NAME}: the engine install failed`];
  if (status.step !== undefined) {
    lines.push(
      at < 0
        ? `step: ${status.step}`
        : `step: ${status.step} (${String(at + 1)} of ${String(INSTALL_STEP_IDS.length)})`,
    );
  }
  if (status.failure !== undefined) {
    lines.push(`kind: ${status.failure.kind}`, `way out: ${status.failure.way}`);
  }
  lines.push(`reason: ${status.reason}`);
  return lines.join('\n');
}

/** The version's mark for a status, the one the settings' engine row and the memory window's engine row both draw (the update itself is only in the settings). */
export function versionMarkOf(status: EnvironmentStatus): VersionMark | null {
  if (status.state === 'installed') {
    return 'latest';
  }
  return status.state === 'needs-sync' ? 'update' : null;
}

/** The input of an engine's act: llama.cpp is named, ComfyUI is the default and sends none. */
export const actInputOf = (engine: 'comfy' | 'llama'): { engine: 'llama' } | undefined =>
  engine === 'llama' ? { engine } : undefined;

/** Whether the engine's act first needs ComfyUI stopped (its install touches the venv; llama.cpp's switch stops the helper itself). */
export const mustStopComfy = (engine: 'comfy' | 'llama', comfy: EngineState | undefined): boolean =>
  engine === 'comfy' && comfy !== undefined && engineLive(comfy);

/** The call that starts a stopped run again, by the state it was stopped in. */
export const restartAfterStop = (
  answer: EnvironmentStatus,
  engine: 'comfy' | 'llama',
): 'install' | 'sync' => {
  const present =
    engine === 'llama' ? answer.llama?.state === 'supplied' : answer.state === 'needs-sync';
  return present ? 'sync' : 'install';
};
