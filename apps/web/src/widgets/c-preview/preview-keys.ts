import { arrowOf, shortcutOf, shortcutPressed } from '../../shared/lib/index.ts';
import { isStrayRepeat, spaceRelease, stageKeyOf } from '../../shared/ui/index.ts';

import type { FrameActionId } from '../../features/frame-actions/index.ts';
import type { StageKey, StageKeyContext } from '../../shared/ui/index.ts';

export { SPACE_TAP_MS } from '../../shared/ui/index.ts';

/**
 * What a key does in the open preview: a key of the viewer's stage (`StageKey`), an action on the frame, Space
 * (`full-area`).
 */
export type PreviewKey =
  | StageKey
  | 'ref'
  | 'prompt'
  | 'params'
  | 'describe'
  | 'edit'
  | 'inpaint'
  | 'comment'
  | 'like'
  | 'dislike'
  | 'favorite'
  | 'variants'
  | 'refine'
  | 'upscale'
  | 'cutout'
  | 'duplicate'
  | 'save'
  | 'reveal'
  | 'copy-image'
  | 'copy-prompt'
  | 'move'
  | 'trash'
  | 'purge'
  | 'restore'
  | 'full-area'
  | 'previous-fine'
  | 'next-fine'
  | 'previous-version'
  | 'next-version'
  | 'side-a'
  | 'side-b'
  | 'rest';

/** The keys that are not actions on the frame: they close the preview, step through the gallery or the card's history, or drive the stage. */
const NON_ACTION_KEYS = [
  'close',
  'previous',
  'next',
  'previous-fine',
  'next-fine',
  'previous-version',
  'next-version',
  'side-a',
  'side-b',
  'zoom-in',
  'zoom-out',
  'fit',
  'actual',
  'full-area',
  'hold',
  'rest',
] as const satisfies readonly PreviewKey[];

/** A key of `NON_ACTION_KEYS`. */
export type NonActionKey = (typeof NON_ACTION_KEYS)[number];

/** Whether `key` is one of `NON_ACTION_KEYS` (not an action of the frame menu). */
export function isNonActionKey(key: PreviewKey): key is NonActionKey {
  return (NON_ACTION_KEYS as readonly PreviewKey[]).includes(key);
}

/** What the keys depend on besides the key itself. */
export interface KeyContext extends StageKeyContext {
  /** Focus is in a text field (the comment): it keeps its keys, Esc among them. */
  typing: boolean;
  /** Some text is selected, so Ctrl+C is the browser's. */
  selection: boolean;
  hasPrevious: boolean;
  hasNext: boolean;
  /** The open card has a live version before / after its main: Shift+← / → move the main there. */
  hasPreviousVersion: boolean;
  hasNextVersion: boolean;
  /** The phone's preview: it has no «На всю область», so Space closes there as the stage's tap does. */
  phone: boolean;
  /** Two frames are compared: the arrows are the border's, never a step to a neighbour. */
  comparing: boolean;
  /** The area mode is on: the frame's keys, the arrows and Space rest (taken, doing nothing); the zoom keys still work. Default false. */
  area?: boolean;
}

/** Which key beyond the stage's a chord of the shortcut `id` is: a frame action (`frame.*`, «Деталізувати» is `refine` here) or «На всю область». */
function previewKeyFor(id: string): Exclude<PreviewKey, StageKey> | undefined {
  if (id === 'preview.full-area') {
    return 'full-area';
  }
  const [group, name] = id.split('.');
  if (group !== 'frame' || name === undefined) {
    return undefined;
  }
  return (name === 'detail' ? 'refine' : name) as Exclude<PreviewKey, StageKey>;
}

/**
 * In a comparison the arrows are the border's (`preview.border`, with Shift the fine step `preview.fine-step`): taken as a step the
 * viewer runs as the border, whatever the neighbours, and a held key repeats. `1` and `2` (`preview.side-a`, `preview.side-b`) show A or B alone.
 */
function compareKey(
  event: KeyboardEvent,
  context: KeyContext,
): 'previous' | 'next' | 'previous-fine' | 'next-fine' | 'side-a' | 'side-b' | null {
  if (!context.comparing) {
    return null;
  }
  const row = shortcutPressed(event, 'compare');
  if (row === 'preview.side-a' || row === 'preview.side-b') {
    return row === 'preview.side-a' ? 'side-a' : 'side-b';
  }
  const left = arrowOf(event) === 'left';
  if (row === 'preview.border') {
    return left ? 'previous' : 'next';
  }
  if (row === 'preview.fine-step') {
    return left ? 'previous-fine' : 'next-fine';
  }
  return null;
}

/** Shift + an arrow outside a comparison moves the card's main along its history, where there is a live version to move to. */
function versionKey(
  event: KeyboardEvent,
  context: KeyContext,
): 'previous-version' | 'next-version' | null {
  if (context.comparing) {
    return null;
  }
  if (arrowOf(event) === 'left') {
    return context.hasPreviousVersion ? 'previous-version' : null;
  }
  return context.hasNextVersion ? 'next-version' : null;
}

/** The actions that only apply in some situations. */
const WHEN: Partial<Record<PreviewKey, (context: KeyContext) => boolean>> = {
  'copy-image': (context) => !context.selection,
};

/** The action or «На всю область» the shortcut row `id` stands for, if it applies now. */
function bound(id: string, context: KeyContext): PreviewKey | null {
  const key = previewKeyFor(id);
  return key !== undefined && (WHEN[key]?.(context) ?? true) ? key : null;
}

/** Whether a step key has a neighbour to go to (the other stage keys always apply). */
function hasNeighbour(key: StageKey, context: KeyContext): boolean {
  if (key === 'previous') {
    return context.hasPrevious;
  }
  return key !== 'next' || context.hasNext;
}

/** What the stage's `close` is here: Esc closes, in either view; a Space tap switches the view (the phone's closes). */
function closeKey(event: KeyboardEvent, context: KeyContext): PreviewKey {
  if (shortcutOf(event, 'preview') === 'preview.full-area') {
    return context.phone ? 'close' : 'full-area';
  }
  return 'close';
}

/**
 * What the release of a Space that armed a pan does: `'full-area'` when it was a tap (held less than `SPACE_TAP_MS`
 * and no drag moved the picture), else nothing.
 */
export function spaceReleaseKey(heldMs: number, dragged: boolean): 'full-area' | null {
  return spaceRelease(heldMs, dragged) === 'close' ? 'full-area' : null;
}

/**
 * The action a keydown asks of the open preview, or null when it is not ours. The stage's keys are
 * `stageKeyOf`'s (Esc alone closes; a Space tap switches «На всю область», and on
 * a zoomed picture a held Space pans, whose keyup switches if it was a tap; the arrows only where there is a
 * neighbour); the rest are the frame's actions. Everything is left alone while the user types: the comment
 * field keeps its keys, Esc among them (it cancels its edit).
 */
export function previewKeyOf(event: KeyboardEvent, context: KeyContext): PreviewKey | null {
  const key = plainKeyOf(event, context);
  return context.area === true && key !== null && !AREA_KEEPS.has(key) ? 'rest' : key;
}

/** The keys that still work in the area mode: the stage's zoom and the Space pan (the mode's own keys are `maskKeyOf`'s). */
const AREA_KEEPS: ReadonlySet<PreviewKey> = new Set<PreviewKey>([
  'zoom-in',
  'zoom-out',
  'fit',
  'actual',
  'hold',
]);

/** `previewKeyOf` with the area mode's rest not applied yet. */
function plainKeyOf(event: KeyboardEvent, context: KeyContext): PreviewKey | null {
  if (context.typing) {
    return null;
  }
  const border = compareKey(event, context);
  if (border !== null) {
    return border;
  }
  const stage = stageKeyOf(event, context);
  if (stage === 'close') {
    return closeKey(event, context);
  }
  if (stage !== null) {
    return hasNeighbour(stage, context) ? stage : null;
  }
  const id = shortcutPressed(event, 'preview');
  if (
    id === null ||
    id === 'preview.close' ||
    id === 'preview.full-area' ||
    isStrayRepeat(event, context)
  ) {
    return null;
  }
  return id === 'preview.version-step' ? versionKey(event, context) : bound(id, context);
}

/** A key that is an action of the frame menu (every `PreviewKey` but `NON_ACTION_KEYS`). */
export type ActionKey = Exclude<PreviewKey, NonActionKey>;

/**
 * The action of the frame menu an action key stands for (so the trash view can ask which ones apply to a trashed
 * frame). Esc, ←, →, the zoom keys and the Space hold are `NON_ACTION_KEYS`, told apart by `isNonActionKey`.
 * «Деталізувати» is `refine` here and `detail` in the menu.
 */
export function previewKeyAction(key: ActionKey): FrameActionId {
  return key === 'refine' ? 'detail' : key;
}
