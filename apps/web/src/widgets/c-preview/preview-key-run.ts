import type { NonActionKey } from './preview-keys.ts';

/** What the table of the keys that are not actions calls. */
export interface KeyRunHandlers {
  /** Esc and the like: the phone's open info sheet first, else the preview. */
  dismiss: () => void;
  /** Two frames are compared: the arrows are the border's. */
  comparing: () => boolean;
  nudgeBorder: (direction: -1 | 1, fine: boolean) => void;
  /** Shows the gallery's neighbour on that side, when there is one. */
  step: (direction: 'previous' | 'next') => void;
  stepVersion: (direction: -1 | 1) => void;
  /** A comparison ends with one side shown alone. */
  side: (side: 'a' | 'b') => void;
  zoom: (command: 'in' | 'out' | 'fit' | 'actual') => void;
  /** Space: «На всю область» on or off (never on the phone). */
  toggleFull: () => void;
  /** The Space hold: zoomed, it arms a pan; on the phone it is a plain close. */
  hold: () => void;
}

/**
 * What the keys that are not actions do: Esc, the arrows (the border's in a comparison), the stage's zoom (on the phone, where there is
 * no stage, they are taken and do nothing), and the Space hold.
 */
export function keyRunTable(h: KeyRunHandlers): Record<NonActionKey, () => unknown> {
  const arrow = (direction: -1 | 1, side: 'previous' | 'next') => (): void => {
    if (h.comparing()) {
      h.nudgeBorder(direction, false);
    } else {
      h.step(side);
    }
  };
  return {
    close: h.dismiss,
    previous: arrow(-1, 'previous'),
    next: arrow(1, 'next'),
    'previous-fine': () => {
      h.nudgeBorder(-1, true);
    },
    'next-fine': () => {
      h.nudgeBorder(1, true);
    },
    'previous-version': () => {
      h.stepVersion(-1);
    },
    'next-version': () => {
      h.stepVersion(1);
    },
    'side-a': () => {
      h.side('a');
    },
    'side-b': () => {
      h.side('b');
    },
    'zoom-in': () => {
      h.zoom('in');
    },
    'zoom-out': () => {
      h.zoom('out');
    },
    fit: () => {
      h.zoom('fit');
    },
    actual: () => {
      h.zoom('actual');
    },
    'full-area': h.toggleFull,
    hold: h.hold,
    // the area mode takes the frame's keys, the arrows and Space and does nothing with them
    rest: () => undefined,
  };
}
