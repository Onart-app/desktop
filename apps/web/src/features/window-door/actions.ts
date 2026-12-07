import { useFrameStore } from '../../entities/frame/index.ts';
import { useWorkspaceStore } from '../../entities/workspace/index.ts';
import {
  actStateOf,
  lookState,
  newestDone,
  nextRedo,
  pickLook,
  spokenLanguage,
  useActStore,
  windowShellBridge,
} from '../../shared/lib/index.ts';
import { failed, go, placeOf, selectFrames } from './show.ts';

import type { Scene, SceneLists } from './scene.ts';
import type { ActEntry, ActOutcome } from '../../shared/lib/index.ts';
import type { Look, UiCommand, UiFill, UiResult, UiShow } from '@onart/contracts';
import type { Router } from 'vue-router';

/** The most frames and rows a state or a history answer lists. */
const LISTED = 50;

/** What the window's actions need of the page; the app layer builds it from the SPA's own doors. */
export interface WindowDeps {
  router: Router;
  /** What is on screen now. */
  scene: () => Scene;
  /** The lists the scene is read from. */
  lists: () => SceneLists;
  /** Opens the settings section `id` through the settings window's own door; false when there is no such section. */
  openSettings: (id: string) => boolean;
  /** The open panel's fill, or null while no panel is mounted. */
  fill: () => ((fill: UiFill) => Promise<UiResult>) | null;
  /** The panel in short, or null while none is mounted. */
  panel: () => Record<string, unknown> | null;
  /** Reloads the page. */
  reload: () => void;
}

/** A command that moves the action history's boundary. */
type HistoryFlip = Extract<UiCommand, { kind: 'undo' | 'redo' | 'back' }>;

/**
 * Whether a flip would touch a row of the anonymous session: its rows stay in the history while the user looks at another workspace.
 * `back` is judged as the walk goes (`walkStep`): rows above its target come back undone, rows up to it done.
 */
export function flipTouchesSession(
  rows: readonly ActEntry[],
  command: HistoryFlip,
  now: number,
): boolean {
  if (command.kind === 'undo') {
    return newestDone(rows, now)?.session === true;
  }
  if (command.kind === 'redo') {
    return nextRedo(rows)?.session === true;
  }
  const at = command.row === null ? -1 : rows.findIndex((row) => row.id === command.row);
  return (
    rows[at]?.session === true ||
    rows.some(
      (row, index) =>
        row.session === true && actStateOf(row, now) === (index > at ? 'done' : 'undone'),
    )
  );
}

/** The row of the action history as an agent reads it. */
const rowOf = (row: ActEntry) => ({ id: row.id, label: row.label, state: row.state });

/** What a flip came to, as the answer. */
function outcomeOf(outcome: ActOutcome): UiResult {
  switch (outcome.kind) {
    case 'done':
      return { done: true, result: { row: rowOf(outcome.entry) } };
    case 'dead':
      return failed('nothing', outcome.reason);
    case 'failed':
      return failed('refused', 'the act could not be flipped now');
    default:
      return failed('nothing', 'nothing to flip');
  }
}

const named = (one: { id: string; name: string } | null) =>
  one === null ? null : { id: one.id, name: one.name };

/** The look in force as an agent reads it: what is picked and the language and theme it came to. */
function lookOf() {
  const { look, tags, dark } = lookState();
  return {
    ...look,
    spoken: spokenLanguage(look, tags),
    dark: look.theme === 'system' ? dark : look.theme === 'dark',
  };
}

/** `window look`: picks the given fields as if picked in the settings, and answers the look in force. */
async function setLook(given: Extract<UiCommand, { kind: 'look' }>['look']): Promise<UiResult> {
  const next: Look = {
    language: given.language ?? lookState().look.language,
    theme: given.theme ?? lookState().look.theme,
  };
  return (await pickLook(next))
    ? { done: true, result: { look: lookOf() } }
    : failed('refused', 'the look could not be kept');
}

/** The state of the window in short: what is on screen, the selection and the panel. */
function stateOf(
  scene: Scene,
  selected: readonly string[],
  panel: Record<string, unknown> | null,
): UiResult {
  return {
    done: true,
    result: {
      open: true,
      view: scene.view,
      workspace: named(scene.workspace),
      project: named(scene.project),
      collection: named(scene.collection),
      frame: scene.frame,
      compare: scene.compare,
      settings: scene.settings,
      look: lookOf(),
      selected: selected.slice(0, LISTED),
      selectedCount: selected.length,
      panel,
    },
  };
}

/** The shell's raise or close, or what a plain browser tab does instead. */
async function throughShell(action: 'raise' | 'close'): Promise<UiResult> {
  const bridge = windowShellBridge();
  if (bridge === undefined) {
    if (action === 'close') {
      return failed('no-shell', 'this window is not in the shell');
    }
    window.focus();
    return { done: true, result: { shell: false } };
  }
  return (await bridge.windowAction(action)).ok
    ? { done: true, result: { shell: true } }
    : failed('refused', 'the shell refused');
}

/**
 * What an agent's commands do in the open window, each through the SPA's own door: the route for a workspace, a project, a
 * collection, a frame and a comparison; the gallery's selection and its `show` intent; the settings window's opener; the panel's fill;
 * the action history's own flips; the shell's bridge. Nothing here draws or toasts. Call it in a component's setup (it reads the stores).
 */
export function createWindowActions(deps: WindowDeps) {
  const frames = useFrameStore();
  const workspaceStore = useWorkspaceStore();
  const acts = useActStore();

  const state = (): UiResult => stateOf(deps.scene(), frames.selected, deps.panel());

  /** `window show`: the page, the viewer or comparison, the settings window and the selection. */
  async function show(asked: UiShow): Promise<UiResult> {
    const place = placeOf(asked, deps.lists());
    if ('done' in place) {
      return place;
    }
    const section = asked.settings ?? asked.catalog;
    if (
      asked.settings !== undefined &&
      asked.catalog !== undefined &&
      asked.settings !== asked.catalog
    ) {
      return failed('refused', 'name one of settings and catalog');
    }
    if (place.workspace !== undefined) {
      workspaceStore.remember(place.workspace);
    }
    await go(deps.router, place, asked);
    if (section !== undefined && !deps.openSettings(section)) {
      return failed('not-found', `no settings section ${section}`);
    }
    return asked.select === undefined ? state() : selectFrames(frames, asked.select);
  }

  /** The panel's fill, when a panel is open. */
  function fill(input: UiFill): Promise<UiResult> {
    const door = deps.fill();
    return door === null
      ? Promise.resolve(failed('not-found', 'no parameters panel is open'))
      : door(input);
  }

  /** `window undo | redo | back`: the history's own flips, never of a row of the anonymous session. */
  async function flip(command: HistoryFlip): Promise<UiResult> {
    if (flipTouchesSession(acts.rows, command, Date.now())) {
      return outcomeOf({ kind: 'none' });
    }
    return outcomeOf(
      await (command.kind === 'back' ? acts.goTo(command.row) : acts.flipLatest(command.kind)),
    );
  }

  /** The command the window runs; the gate (`door.ts`) has judged the sender, the age and the session already. */
  async function run(command: UiCommand): Promise<UiResult> {
    switch (command.kind) {
      case 'state':
        return state();
      case 'show':
        return show(command.show);
      case 'fill':
        return fill(command.fill);
      case 'history':
        return {
          done: true,
          result: {
            rows: acts.rows
              .filter((row) => row.session !== true)
              .slice(-LISTED)
              .map(rowOf),
          },
        };
      case 'undo':
      case 'redo':
      case 'back':
        return flip(command);
      case 'raise':
      case 'close':
        return throughShell(command.kind);
      case 'look':
        return setLook(command.look);
      case 'reload':
        // the answer goes out first: the page is gone a moment after
        setTimeout(deps.reload, 50);
        return { done: true };
    }
  }

  return { run };
}
