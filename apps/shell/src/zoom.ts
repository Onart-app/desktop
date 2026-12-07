/**
 * The window's zoom: Ctrl+=, Ctrl+− and Ctrl+0 heard by the shell itself (the window has no application menu, so nothing else
 * carries them), the settings row's steps over the bridge, one factor for every page of the window, remembered in
 * `<data>/shell/zoom.json` and applied live. The chords are the ones of the keys sheet's «Масштаб вікна» rows
 * (`shared/lib/shortcuts.ts` of the web app; a test compares them). Everything goes through ports.
 */
import { dirname, join } from 'node:path';

import { ZOOM_CHANNEL } from './bridge.ts';
import { errorText } from './shell-log.ts';

import type { ZoomAction, ZoomState } from './bridge.ts';
import type { DataFolderFilesPort, ShellKey, ShellWindow } from './ports.ts';
import type { ShellLog } from './shell-log.ts';

/** The factors the zoom steps through; 1 is 100 %. The one list: the zoom push carries it, and the settings row draws its steps from there. */
export const ZOOM_STEPS: readonly number[] = [
  0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3,
];

/** The zoom of a window that was never zoomed. */
const NORMAL = 1;

/**
 * The keys, by physical key, that step the zoom; all with Ctrl alone (Shift is allowed where it types the sign). The keys
 * sheet lists the same chords in its `window-zoom` rows (`shared/lib/shortcuts.ts` of the web app); a test compares the two.
 */
export const ZOOM_KEYS: Readonly<
  Record<string, { readonly action: ZoomAction; readonly withShift: boolean }>
> = {
  Equal: { action: 'in', withShift: true },
  NumpadAdd: { action: 'in', withShift: false },
  Minus: { action: 'out', withShift: true },
  NumpadSubtract: { action: 'out', withShift: false },
  Digit0: { action: 'reset', withShift: false },
  Numpad0: { action: 'reset', withShift: false },
};

/** What a key press asks of the zoom; undefined for any other key. */
export const zoomKeyOf = (key: ShellKey): ZoomAction | undefined => {
  if (!key.control || key.alt || key.meta) return undefined;
  const found = ZOOM_KEYS[key.code];
  if (found === undefined || (key.shift && !found.withShift)) return undefined;
  return found.action;
};

/** The step nearest to `factor`: a stored factor that is odd or off the list becomes a listed one. */
const nearestStep = (factor: number): number =>
  ZOOM_STEPS.reduce((best, step) =>
    Math.abs(step - factor) < Math.abs(best - factor) ? step : best,
  );

/** The factor after `action` from `factor`. */
export const steppedZoom = (factor: number, action: ZoomAction): number => {
  const now = nearestStep(factor);
  if (action === 'reset') return NORMAL;
  const at = ZOOM_STEPS.indexOf(now);
  const next = ZOOM_STEPS[action === 'in' ? at + 1 : at - 1];
  return next ?? now;
};

/** The factor a stored text holds; 1 for anything that is not a factor. */
export const storedZoom = (text: string | undefined): number => {
  if (text === undefined) return NORMAL;
  try {
    const parsed: unknown = JSON.parse(text);
    const factor =
      typeof parsed === 'object' && parsed !== null && 'factor' in parsed
        ? parsed.factor
        : undefined;
    return typeof factor === 'number' && Number.isFinite(factor) ? nearestStep(factor) : NORMAL;
  } catch {
    // A file that is not JSON is a zoom that was never set.
    return NORMAL;
  }
};

/** The window's zoom as the bridge and the keys use it. */
export interface WindowZoom {
  /** The zoom now. */
  state(): ZoomState;
  /** Steps the zoom, applies it to the window, remembers it and tells the page; answers how it stands after. */
  apply(action: ZoomAction): ZoomState;
}

/** What the zoom is made from. */
export interface WindowZoomDeps {
  readonly window: ShellWindow;
  readonly files: DataFolderFilesPort;
  readonly log: ShellLog;
  /** The absolute data dir; the factor lives below its `shell` folder. */
  readonly dataDir: string;
}

/** The file that remembers the factor. */
export const zoomFile = (dataDir: string): string => join(dataDir, 'shell', 'zoom.json');

/** Reads the remembered factor; a file that cannot be read is logged and means 100 %. */
const remembered = async ({ files, log, dataDir }: WindowZoomDeps): Promise<number> => {
  try {
    return storedZoom(await files.readText(zoomFile(dataDir)));
  } catch (error) {
    log.warn('zoom-read-failed', { reason: errorText(error) });
    return NORMAL;
  }
};

/**
 * Starts the zoom of the studio window: reads the remembered factor, applies it now and after every page load (Chromium keeps a
 * zoom per page address, and the shell's own pages are other addresses), and hears the three keys.
 */
export const startWindowZoom = async (deps: WindowZoomDeps): Promise<WindowZoom> => {
  const { window, files, log, dataDir } = deps;
  let factor = await remembered(deps);
  /** Saves one after another, so two quick presses never write the same temp file at once. */
  let saving: Promise<void> = Promise.resolve();
  const state = (): ZoomState => ({ available: true, factor, steps: ZOOM_STEPS });
  const show = (): void => {
    if (!window.isDestroyed()) window.setZoomFactor(factor);
  };
  const save = (): void => {
    const text = JSON.stringify({ factor });
    saving = saving
      .then(async () => {
        await files.makeFolder(dirname(zoomFile(dataDir)));
        await files.writeAtomic(zoomFile(dataDir), `${text}\n`);
      })
      .catch((error: unknown) => {
        log.warn('zoom-save-failed', { reason: errorText(error) });
      });
  };
  const apply = (action: ZoomAction): ZoomState => {
    const next = steppedZoom(factor, action);
    if (next !== factor) {
      factor = next;
      show();
      save();
      window.send(ZOOM_CHANNEL, state());
      log.info('zoom', { factor });
    }
    return state();
  };
  show();
  window.onLoaded(show);
  window.onKeyDown((key, prevent) => {
    const action = zoomKeyOf(key);
    if (action === undefined) return;
    prevent();
    apply(action);
  });
  return { state, apply };
};
