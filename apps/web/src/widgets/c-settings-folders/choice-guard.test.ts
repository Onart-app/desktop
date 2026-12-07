import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';

import CFolderNotes from './c-folder-notes/index.vue';
import { createKeyGuard } from './choice-guard.ts';

import type { Notes } from './folders-view.ts';

const facts: Notes = { kind: 'facts', parts: [] };
const choice: Notes = { kind: 'choice', left: 'У старій теці 3 проєкти', busy: false };

const key = (type: 'keydown' | 'keyup', code: string): void => {
  window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
};
/** A click as a key makes it (`detail` 0) or a pointer does (1). */
const click = (button: Element, detail: number): void => {
  button.dispatchEvent(new MouseEvent('click', { detail, bubbles: true }));
};

describe('createKeyGuard', () => {
  it('bars the keys down at arming until each is released, and never a pointer click', () => {
    const guard = createKeyGuard();
    guard.down('Enter');
    guard.arm();
    expect(guard.blocks({ detail: 0 })).toBe(true);
    expect(guard.blocks({ detail: 1 })).toBe(false);
    guard.up('Enter');
    expect(guard.blocks({ detail: 0 })).toBe(false);
  });

  it('does not bar a key pressed after arming', () => {
    const guard = createKeyGuard();
    guard.arm();
    guard.down('Enter');
    expect(guard.blocks({ detail: 0 })).toBe(false);
  });
});

describe('the gallery choice under the press that committed the folder', () => {
  it('ignores that key’s click on «Перенести» until the key is released, then answers', async () => {
    const wrapper = mount(CFolderNotes, {
      props: { notes: facts, interactive: true, placement: 'below' },
      attachTo: document.body,
    });
    key('keydown', 'Enter');
    await wrapper.setProps({ notes: choice });
    const move = wrapper.get('[data-testid="folder-move"]').element;

    click(move, 0);
    click(move, 0);
    expect(wrapper.emitted('move')).toBeUndefined();

    click(move, 1);
    expect(wrapper.emitted('move')).toHaveLength(1);

    key('keyup', 'Enter');
    click(move, 0);
    expect(wrapper.emitted('move')).toHaveLength(2);
    wrapper.unmount();
  });
});
