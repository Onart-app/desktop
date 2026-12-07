import { describe, it } from 'vitest';

import { auditHandler } from '../../testing/shortcut-audit.ts';
import { maskKeyOf } from './mask-keys.ts';
import { previewKeyOf } from './preview-keys.ts';

describe('the preview against the shortcuts list', () => {
  it('reads exactly the chords the list gives it, each to the action it names', () => {
    auditHandler(
      'preview',
      (event) =>
        previewKeyOf(event, {
          typing: false,
          onButton: false,
          selection: false,
          hasPrevious: true,
          hasNext: true,
          hasPreviousVersion: true,
          hasNextVersion: true,
          zoomed: false,
          phone: false,
          comparing: false,
        }),
      {
        Space: 'full-area',
        Escape: 'close',
        ArrowLeft: 'previous',
        ArrowRight: 'next',
        'Shift+ArrowLeft': 'previous-version',
        'Shift+ArrowRight': 'next-version',
        KeyR: 'ref',
        KeyT: 'prompt',
        KeyA: 'params',
        KeyI: 'describe',
        KeyE: 'edit',
        'Shift+KeyE': 'inpaint',
        KeyC: 'comment',
        KeyV: 'variants',
        KeyD: 'refine',
        Digit2: 'upscale',
        KeyB: 'cutout',
        KeyP: 'like',
        KeyO: 'dislike',
        KeyF: 'favorite',
        'Ctrl+KeyD': 'duplicate',
        'Ctrl+Shift+KeyS': 'save',
        'Shift+Alt+KeyR': 'reveal',
        'Ctrl+KeyC': 'copy-image',
        'Ctrl+Shift+KeyC': 'copy-prompt',
        Delete: 'trash',
        'Shift+Delete': 'purge',
        KeyU: 'restore',
        KeyM: 'move',
        Equal: 'zoom-in',
        'Shift+Equal': 'zoom-in',
        NumpadAdd: 'zoom-in',
        Minus: 'zoom-out',
        NumpadSubtract: 'zoom-out',
        'Shift+Digit1': 'fit',
        'Shift+Digit0': 'actual',
      },
    );
  });

  it("reads the border's arrows and the side keys 1 and 2 in a comparison, and nothing else that a comparison adds", () => {
    const keyIn = (event: KeyboardEvent, comparing: boolean, neighbours: boolean) =>
      previewKeyOf(event, {
        typing: false,
        onButton: false,
        selection: false,
        hasPrevious: neighbours,
        hasNext: neighbours,
        hasPreviousVersion: false,
        hasNextVersion: false,
        zoomed: false,
        phone: false,
        comparing,
      });
    auditHandler(
      'compare',
      // what a comparison reads otherwise than the same keys, with no neighbour to step to (2 is «Збільшити до 2048» alone)
      (event) => {
        const together = keyIn(event, true, false);
        return together === keyIn(event, false, false) ? null : together;
      },
      {
        ArrowLeft: 'previous',
        ArrowRight: 'next',
        'Shift+ArrowLeft': 'previous-fine',
        'Shift+ArrowRight': 'next-fine',
        Digit1: 'side-a',
        Digit2: 'side-b',
      },
    );
  });

  it('reads exactly the chords the list gives the area mode, each to the key it names', () => {
    auditHandler('mask', (event) => maskKeyOf(event, { typing: false, onButton: false }), {
      KeyB: 'brush',
      KeyE: 'eraser',
      KeyH: 'hand',
      BracketLeft: 'smaller',
      BracketRight: 'bigger',
      Enter: 'done',
      Escape: 'leave',
    });
  });
});
