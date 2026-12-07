import {
  arrowOf,
  joinKeys,
  shortcutKeys,
  shortcutOf,
  shortcutPressed,
  zoomsIn,
} from '../../lib/index.ts';

import type { Arrow } from '../../lib/index.ts';

/** What a key does to a viewer's stage (`stageKeyOf`): leave, step to a neighbour, zoom, or pan with Space. */
export type StageKey =
  'close' | 'previous' | 'next' | 'zoom-in' | 'zoom-out' | 'fit' | 'actual' | 'hold';

/** What the stage's keys depend on besides the key itself. */
export interface StageKeyContext {
  /** The picture is zoomed (not at fit): Space arms a pan instead of closing. */
  zoomed: boolean;
  /** Focus is on a button, where Space presses it. */
  onButton: boolean;
}

/**
 * The hint of the light viewer's «Назад»: it keeps the stage's Space rule (a tap closes, `stageKeyOf`), while the
 * shared `preview.close` binding is Esc only since the gallery's Space switches «На всю область». Kept beside that rule.
 */
export const STAGE_CLOSE_KBD = joinKeys(
  shortcutKeys('preview.close'),
  shortcutKeys('preview.full-area'),
);

/** How long a Space held while zoomed still counts as a tap that closes on release, in ms. */
export const SPACE_TAP_MS = 400;

/** The stage key an arrow steps to: ← the previous picture, → the next one. */
const STEP_KEYS: Partial<Record<Arrow, StageKey>> = { left: 'previous', right: 'next' };

/** The stage's rows that a held press repeats: the arrows and the zoom steps (the comparison's border keys are read apart, and repeat). */
const REPEATING_ROWS: ReadonlySet<string> = new Set(['preview.step', 'preview.zoom']);

/**
 * A held key repeats only the arrows and the zoom steps; every action fires once per press. A held Space repeats
 * while zoomed, so that the repeats are swallowed like the press that armed the pan.
 */
export const isStrayRepeat = (event: KeyboardEvent, context: { zoomed: boolean }): boolean => {
  const id = shortcutOf(event, 'preview');
  return (
    event.repeat && !REPEATING_ROWS.has(id ?? '') && !(id === 'preview.full-area' && context.zoomed)
  );
};

/**
 * The stage key a keydown asks for, or null when it is not one: Esc (alone) and Space close (Space on a zoomed
 * picture is `hold`: it arms a pan, and the keyup closes if it was a tap, `spaceRelease`; on a focused button Space
 * presses the button), ←/→ step, + / − zoom, Shift+1 fits, Shift+0 shows 100%. The Ctrl chords of the same keys are the window's own
 * zoom and are left to it. Whether a neighbour exists is the caller's to judge. The gallery's preview builds its
 * key map on this one (`preview-keys.ts`, where a Space tap is «На всю область», not a close); the light viewer uses
 * it as it is. Every key is a row of `preview.*` (`shortcutOf`, which reads Cmd as Ctrl).
 */
export function stageKeyOf(event: KeyboardEvent, context: StageKeyContext): StageKey | null {
  const id = shortcutPressed(event, 'preview');
  if (id === 'preview.close') {
    return 'close';
  }
  if (id === null || isStrayRepeat(event, context)) {
    return null;
  }
  return stageOfRow(id, event, context);
}

/** The stage key of the `preview.*` row `id` a press matched (`stageKeyOf` has checked the modifiers and the repeats). */
function stageOfRow(id: string, event: KeyboardEvent, context: StageKeyContext): StageKey | null {
  switch (id) {
    case 'preview.step': {
      const arrow = arrowOf(event);
      return arrow === null ? null : (STEP_KEYS[arrow] ?? null);
    }
    case 'preview.zoom':
      return zoomsIn(event) ? 'zoom-in' : 'zoom-out';
    case 'preview.fit':
      return 'fit';
    case 'preview.actual':
      return 'actual';
    case 'preview.full-area':
      // a tap closes, on a zoomed picture it holds a pan; where it presses a button it is the button's. Its row in the
      // list is the preview's (`preview.full-area`), which reads the tap as its own key (`previewKeyOf`)
      return context.onButton ? null : context.zoomed ? 'hold' : 'close';
    default:
      return null;
  }
}

/**
 * What the release of a Space that armed a pan does: `'close'` when it was a tap (held less than `SPACE_TAP_MS` and
 * no drag moved the picture meanwhile), else nothing.
 */
export function spaceRelease(heldMs: number, dragged: boolean): 'close' | null {
  return heldMs < SPACE_TAP_MS && !dragged ? 'close' : null;
}
