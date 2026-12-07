import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import CSettingsNav from './index.vue';

const SECTIONS = [
  { id: 'env', label: 'Оточення', icon: 'folder-open' },
  { id: 'models', label: 'Моделі', icon: 'gallery' },
  { id: 'llm', label: 'Асистент', icon: 'llm' },
] as const;

afterEach(() => {
  document.body.replaceChildren();
});

const mountNav = (props: Record<string, unknown> = {}) =>
  mount(CSettingsNav, {
    props: { sections: SECTIONS, current: 'models', ...props },
    attachTo: document.body,
  });

/** The row of section `id`; fails when it is not drawn. */
const rowOf = (nav: ReturnType<typeof mountNav>, id: string): HTMLElement => {
  const row = nav.find(`[data-section="${id}"]`).element;
  if (!(row instanceof HTMLElement)) {
    throw new Error(`no row ${id}`);
  }
  return row;
};

const press = (row: Element, key: string, init: KeyboardEventInit = {}): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', {
    key,
    code: key,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  row.dispatchEvent(event);
  return event;
};

describe('c-settings-nav', () => {
  it('selects a row on press', async () => {
    const nav = mountNav();
    await nav.get('[data-section="llm"]').trigger('click');
    expect(nav.emitted('select')).toEqual([['llm']]);
  });

  it('moves with the arrows and opens the row it lands on when asked to', () => {
    const nav = mountNav({ moveOpens: true });
    const [env, models, llm] = [rowOf(nav, 'env'), rowOf(nav, 'models'), rowOf(nav, 'llm')];
    models.focus();
    expect(press(models, 'ArrowDown').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(llm);
    press(llm, 'ArrowDown');
    expect(document.activeElement, 'stops at the last row').toBe(llm);
    press(llm, 'ArrowUp');
    press(models, 'ArrowUp');
    expect(document.activeElement).toBe(env);
    expect(nav.emitted('select')).toEqual([['llm'], ['llm'], ['models'], ['env']]);
  });

  it('only moves, without opening, on the phone list', () => {
    const nav = mountNav();
    const [env, models] = [rowOf(nav, 'env'), rowOf(nav, 'models')];
    env.focus();
    press(env, 'ArrowDown');
    expect(document.activeElement).toBe(models);
    expect(nav.emitted('select')).toBeUndefined();
  });

  it('focuses the current row, else the first', () => {
    const nav = mountNav();
    (nav.vm as unknown as { focusCurrent: () => void }).focusCurrent();
    expect(document.activeElement?.getAttribute('data-section')).toBe('models');
    nav.unmount();
    const none = mountNav({ current: null });
    (none.vm as unknown as { focusCurrent: () => void }).focusCurrent();
    expect(document.activeElement?.getAttribute('data-section')).toBe('env');
  });

  it('stands a foot row apart when the foot is pinned, and in the list when it is not; the arrows walk both', () => {
    const sections = [...SECTIONS, { id: 'credits', label: 'Подяки', icon: 'credits', foot: true }];
    const pinned = mountNav({ sections, pinFoot: true });
    expect(
      pinned.get('[data-testid="settings-foot"]').find('[data-section="credits"]').exists(),
    ).toBe(true);
    expect(pinned.get('.c-settings-nav__items').find('[data-section="credits"]').exists()).toBe(
      false,
    );
    const llm = rowOf(pinned, 'llm');
    llm.focus();
    press(llm, 'ArrowDown');
    expect(document.activeElement).toBe(rowOf(pinned, 'credits'));
    pinned.unmount();
    const flat = mountNav({ sections });
    expect(flat.find('[data-testid="settings-foot"]').exists()).toBe(false);
    expect(flat.get('.c-settings-nav__items').find('[data-section="credits"]').exists()).toBe(true);
  });
});
