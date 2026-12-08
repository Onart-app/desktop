import { nextTick } from 'vue';
import { describe, expect, it } from 'vitest';

import { w as words } from '../shared/i18n/index.ts';
import { installShell } from '../testing/app-studio.ts';
import { fakeSettingsStudio } from '../testing/settings-studio.ts';
import { until } from '../testing/until.ts';
import { openAppSection, useAppHarness } from './app-harness.ts';
import { onPage } from './settings-harness.ts';

import type { ShellZoom, ShellZoomAction } from '../shared/lib/index.ts';

useAppHarness();

const STEPS = [0.9, 1, 1.1, 1.25];
const control = () => onPage('[data-testid="app-zoom"]');
const press = (label: string) =>
  control().querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)?.click();
const more = () => press(words().web.shared.ui.stepper.more);
const less = () => press(words().web.shared.ui.stepper.less);
const shown = (): string | undefined => control().querySelector('input')?.value;

/** The shell's zoom as a test drives it: the factor it keeps, the actions the page sent, and the push a key would make. */
function installZoom() {
  const shell = installShell();
  const listeners = new Set<(zoom: ShellZoom) => void>();
  const zoom = { factor: 1, actions: [] as ShellZoomAction[] };
  const state = (): ShellZoom => ({ available: true, factor: zoom.factor, steps: STEPS });
  const bridge = Reflect.get(window, 'onartShell') as object;
  Reflect.set(window, 'onartShell', {
    ...bridge,
    getZoom: () => Promise.resolve(state()),
    zoomAction: (action: ShellZoomAction) => {
      zoom.actions.push(action);
      const at = STEPS.indexOf(zoom.factor) + (action === 'in' ? 1 : action === 'out' ? -1 : 0);
      zoom.factor = action === 'reset' ? 1 : (STEPS[at] ?? zoom.factor);
      return Promise.resolve(state());
    },
    onZoom: (listener: (next: ShellZoom) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });
  return {
    shell,
    zoom,
    listeners,
    /** A key changed the zoom in the shell. */
    push: (factor: number) => {
      zoom.factor = factor;
      for (const listener of listeners) listener(state());
    },
  };
}

describe('the «Застосунок» section: the window’s zoom', () => {
  it('shows the shell’s zoom, one step a press of − or +, and follows a change made by a key', async () => {
    const w = installZoom();
    await openAppSection(fakeSettingsStudio());
    await until(() => {
      expect(shown()).toBe('100');
    });
    more();
    await until(() => {
      expect(shown()).toBe('110');
    });
    less();
    await nextTick();
    less();
    await until(() => {
      expect(shown()).toBe('90');
    });
    expect(w.zoom.actions).toEqual(['in', 'out', 'out']);
    w.push(1.25);
    await until(() => {
      expect(shown()).toBe('125');
    });
  });

  it('stops at the shell’s ends, leaves the value where the presses put it, and lands a typed number on the nearest step', async () => {
    const w = installZoom();
    await openAppSection(fakeSettingsStudio());
    await until(() => {
      expect(shown()).toBe('100');
    });
    more();
    await nextTick();
    more();
    await until(() => {
      expect(shown()).toBe('125');
    });
    // a press at the end does nothing, and the value stays
    more();
    await nextTick();
    expect(shown()).toBe('125');
    expect(w.zoom.actions).toEqual(['in', 'in']);

    const input = control().querySelector('input');
    if (input === null) throw new Error('no field');
    input.value = '95';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('blur'));
    await until(() => {
      expect(shown()).toBe('90');
    });
    expect(w.zoom.actions).toEqual(['in', 'in', 'out', 'out', 'out']);
  });
});
