import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { PENCIL, demoStudio, mib } from '../testing/loras-studio.ts';
import { QWEN } from '../testing/fake-models.ts';
import { click } from './gallery-harness.ts';
import {
  detailOf,
  detailReady,
  inRow,
  needIn,
  openLoras,
  pressKey,
  rowsDrawn,
  useLorasHarness,
  wordOf,
} from './loras-harness.ts';
import { find, modal, onPage, openApp, pickLocalType, settingsReady } from './settings-harness.ts';
import { until } from '../testing/until.ts';

useLorasHarness();

describe('the «LoRA» section: the detail', () => {
  it('keeps Esc in the section when focus is on the detail’s text, on the window around it or on the body', async () => {
    const m = await openLoras(demoStudio());
    await rowsDrawn(3);
    click(needIn(PENCIL, 'lora-name'));
    await detailReady();
    // a press on the description focuses the nearest focusable ancestor: the detail itself, inside the widget
    const readme = onPage('[data-testid="lora-readme"]');
    const section = onPage('[data-testid="lora-detail"]');
    expect(section.getAttribute('tabindex')).toBe('-1');
    section.focus();
    const first = pressKey('Escape', readme);
    expect(first.defaultPrevented).toBe(true);
    await until(() => {
      expect(detailOf()).toBe('');
    });
    expect(modal()).toBeDefined();
    // the detail again; now focus has fallen to the section around the widget (a press on blank space)
    click(needIn(PENCIL, 'lora-name'));
    await detailReady();
    const around = onPage('[data-testid="settings-section"]');
    around.focus();
    expect(document.activeElement).toBe(around);
    pressKey('Escape');
    await until(() => {
      expect(detailOf()).toBe('');
    });
    expect(modal()).toBeDefined();
    expect(m.router.currentRoute.value.query.settings).toBe('local-models');
    // and a third time with focus on the window's own box
    click(needIn(PENCIL, 'lora-name'));
    await detailReady();
    const box = onPage('[data-settings-modal]');
    box.focus();
    pressKey('Escape', box);
    await until(() => {
      expect(detailOf()).toBe('');
    });
    expect(modal()).toBeDefined();
    // with the list showing, Esc closes the modal as before
    pressKey('Escape', box);
    await until(() => {
      expect(find('[data-settings-modal]')).toBeNull();
    });
  });

  it('keeps Esc in the section with focus on the body when the section was switched to after the window opened', async () => {
    // the window's guard is added when the window opens; the section's listener only when «LoRA» is shown, so the guard is first
    const m = await openApp('/settings/models', demoStudio());
    await settingsReady();
    await until(() => {
      expect(find('[data-testid="local-type"]')).not.toBeNull();
    });
    await pickLocalType('LoRA');
    await rowsDrawn(3);
    click(needIn(PENCIL, 'lora-name'));
    await detailReady();
    // the button under the pointer is swapped, focus falls to the body
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).toBe(document.body);
    const event = pressKey('Escape', document.body);
    expect(event.defaultPrevented).toBe(true);
    await until(() => {
      expect(detailOf()).toBe('');
    });
    expect(modal()).toBeDefined();
    expect(m.router.currentRoute.value.query.settings).toBe('local-models');
  });
});

describe('the «LoRA» section: downloads', () => {
  it('goes download → у черзі → 42% → check, and reads the catalog again', async () => {
    const studio = demoStudio();
    await openLoras(studio);
    await rowsDrawn(3);
    click(needIn(PENCIL, 'lora-download'));
    await until(() => {
      expect(studio.downloads).toEqual([{ model: QWEN, repo: PENCIL, path: 'lora.safetensors' }]);
    });
    await until(() => {
      expect(wordOf(PENCIL)).toBe(w().web.entities.modelFiles.state.queued);
    });
    expect(inRow(PENCIL, 'lora-download')).toBeNull();
    expect(inRow(PENCIL, 'lora-cancel')?.getAttribute('aria-label')).toBe(w().common.stopDownload);
    studio.progress(PENCIL, 'lora.safetensors', Math.ceil(mib(295) * 0.42));
    await until(() => {
      expect(wordOf(PENCIL)).toBe('42%');
    });
    const listCalls = studio.calls.hubList;
    studio.finish(PENCIL, 'lora.safetensors');
    await until(() => {
      expect(inRow(PENCIL, 'lora-installed')).not.toBeNull();
    });
    expect(wordOf(PENCIL)).toBe('');
    expect(inRow(PENCIL, 'lora-cancel')).toBeNull();
    // the end refetched the list
    expect(studio.calls.hubList).toBeGreaterThan(listCalls);
  });

  it('refetches the list on a `loras.hub` event', async () => {
    const studio = demoStudio();
    await openLoras(studio);
    await rowsDrawn(3);
    const before = studio.calls.hubList;
    studio.emitHub();
    await until(() => {
      expect(studio.calls.hubList).toBeGreaterThan(before);
    });
  });

  describe('the picture viewer', () => {
    const viewerOf = (): HTMLElement | null => find('[data-testid="image-viewer"]');
    const openViewer = async (): Promise<Awaited<ReturnType<typeof openLoras>>> => {
      const m = await openLoras(demoStudio());
      await rowsDrawn(3);
      click(needIn(PENCIL, 'lora-name'));
      await detailReady();
      click(onPage('[data-testid="hub-strip-tile"]'));
      await until(() => {
        expect(viewerOf()).not.toBeNull();
      });
      return m;
    };

    it('takes Esc first: viewer, then the card with the focus on its tile, then the window', async () => {
      const m = await openViewer();
      // a press on the picture leaves the focus on the viewer's root, whose keys still work
      pressKey('Escape', viewerOf());
      await until(() => {
        expect(viewerOf()).toBeNull();
      });
      expect(detailOf()).toBe(PENCIL);
      expect(onPage('.p-settings__main').hasAttribute('inert')).toBe(false);
      await until(() => {
        expect(document.activeElement?.getAttribute('data-testid')).toBe('hub-strip-tile');
      });
      pressKey('Escape');
      await until(() => {
        expect(detailOf()).toBe('');
      });
      expect(modal()).toBeDefined();
      pressKey('Escape');
      await until(() => {
        expect(m.router.currentRoute.value.query.settings).toBeUndefined();
      });
    });
  });
});
