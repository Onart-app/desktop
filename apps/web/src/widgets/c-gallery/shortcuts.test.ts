import { describe, it } from 'vitest';

import { auditHandler } from '../../testing/shortcut-audit.ts';
import { galleryKey, pendingKeyOf } from './keys.ts';

import type { GalleryKey } from './keys.ts';

/** The gallery's answer to a key as one word: `move:left`, `extend:left`, `edge:first`, `rows:1`, `clear`, `action:ref`. */
function word(key: GalleryKey | null): string | null {
  if (key === null) {
    return null;
  }
  switch (key.kind) {
    case 'move':
      return `${key.extend ? 'extend' : 'move'}:${key.direction}`;
    case 'rows':
      return `rows:${String(key.direction)}`;
    case 'edge':
      return `edge:${key.edge}`;
    case 'clear':
      return 'clear';
    case 'search':
      return 'search';
    case 'action':
      return `action:${key.action}`;
  }
}

describe('the gallery against the shortcuts list', () => {
  it('reads exactly the chords the list gives it, each to the action it names', () => {
    auditHandler('gallery', (event) => word(galleryKey(event, true)), {
      Space: 'action:open',
      Enter: 'action:open',
      ArrowLeft: 'move:left',
      ArrowRight: 'move:right',
      ArrowUp: 'move:up',
      ArrowDown: 'move:down',
      'Shift+ArrowLeft': 'extend:left',
      'Shift+ArrowRight': 'extend:right',
      'Shift+ArrowUp': 'extend:up',
      'Shift+ArrowDown': 'extend:down',
      Home: 'edge:first',
      End: 'edge:last',
      'Ctrl+KeyA': 'action:select-all',
      Escape: 'clear',
      'Ctrl+KeyF': 'search',
      Minus: 'rows:-1',
      NumpadSubtract: 'rows:-1',
      Equal: 'rows:1',
      NumpadAdd: 'rows:1',
      KeyR: 'action:ref',
      KeyT: 'action:prompt',
      KeyA: 'action:params',
      KeyI: 'action:describe',
      KeyE: 'action:edit',
      'Shift+KeyE': 'action:inpaint',
      KeyC: 'action:comment',
      KeyV: 'action:variants',
      KeyD: 'action:detail',
      Digit2: 'action:upscale',
      KeyB: 'action:cutout',
      KeyP: 'action:like',
      KeyO: 'action:dislike',
      KeyF: 'action:favorite',
      KeyM: 'action:move',
      'Ctrl+BracketRight': 'action:to-start',
      'Ctrl+BracketLeft': 'action:to-end',
      'Ctrl+KeyD': 'action:duplicate',
      'Ctrl+Shift+KeyS': 'action:save',
      'Shift+Alt+KeyR': 'action:reveal',
      'Ctrl+KeyC': 'action:copy-image',
      'Ctrl+Shift+KeyC': 'action:copy-prompt',
      KeyU: 'action:restore',
      KeyK: 'action:keep-only',
      Delete: 'action:trash',
      'Shift+Delete': 'action:purge',
    });
  });

  it('reads Del and Shift+Del on a pending tile, and nothing else', () => {
    auditHandler('pending', (event) => pendingKeyOf(event), {
      Delete: 'job',
      'Shift+Delete': 'turn',
    });
  });
});
