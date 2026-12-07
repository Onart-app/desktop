import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { useActStore } from '../shared/lib/index.ts';
import { fakeMemoryPart, STUB_PART } from '../testing/fake-memory.ts';
import { makeQueueScene } from '../testing/queue-scene.ts';
import { toastButton, toasts } from './environment-harness.ts';
import { click, need } from './gallery-harness.ts';
import { installMemoryHooks, openScene, openWindow } from './memory-harness.ts';
import { setWidth } from './settings-harness.ts';
import { until } from '../testing/until.ts';

installMemoryHooks();

const ENCODER = 'TextEnc:1111111111111111';
const VAE = 'Vae:2222222222222222';

/** A scene whose chosen set is the stub's diffusion part (held in VRAM) and an encoder and a VAE, both absent. */
function sceneWithAbsentParts() {
  const scene = makeQueueScene();
  const { queue } = scene;
  queue.setMemory({
    parts: [
      ...queue.memory.parts,
      fakeMemoryPart({
        key: ENCODER,
        role: 'textEncoder',
        name: 'Кодувальник тексту',
        sizeMb: 8900,
      }),
      fakeMemoryPart({ key: VAE, role: 'vae', name: 'VAE', sizeMb: 600 }),
    ],
  });
  return scene;
}

/** Answers the scene's `settings.set` and keeps its inputs, in order. */
function recordSettings(queue: ReturnType<typeof makeQueueScene>['queue']): unknown[] {
  const sets: unknown[] = [];
  const client = queue.client as unknown as Record<string, Record<string, unknown>>;
  client.settings = {
    ...client.settings,
    set: (input: unknown) => {
      sets.push(input);
      return Promise.resolve({});
    },
  };
  return sets;
}

/** A key pressed on `target`, as the browser sends it (by the physical key). */
function press(target: Element, code: string, init: KeyboardEventInit = {}): void {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true, ...init }),
  );
}

const popover = (): HTMLElement => need(document.body, '[data-testid="memory-popover"]');
/** The open menu's row called `label`: the exact word first («RAM» is also the end of «VRAM»). */
const menuItem = (label: string): HTMLElement => {
  const items = [
    ...document.body.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"]'),
  ];
  const found =
    items.find((item) => item.textContent.trim() === label) ??
    items.find((item) => item.textContent.includes(label));
  if (found === undefined) {
    throw new Error(`no menu row «${label}»`);
  }
  return found;
};

/** A button of a window row by its test id: `place`, `memory-load`, `memory-unload`, `memory-cancel`, `restart`. */
const button = (row: HTMLElement, id: string): HTMLElement => need(row, `[data-testid="${id}"]`);

describe('the memory window and its keys', () => {
  it('opens by [G] or [Alt]+[G] from a field, unloads everything from inside by [Shift]+[L], walks by the arrows, acts by [Enter], closes by [G]', async () => {
    const scene = sceneWithAbsentParts();
    const { queue } = scene;
    const sets = recordSettings(queue);
    await openScene(scene);

    press(document.body, 'KeyG');
    await until(() => {
      expect(popover()).not.toBeNull();
    });
    // the window has the focus: its keys come from inside it (the page-wide ones ignore a dialog)
    // ↓ lands on the engines' head, ↓ on the diffusion row, ↓ on the language row, ↓ on the first group head, ↓ again on its first row
    press(popover(), 'ArrowDown');
    expect(document.activeElement?.matches('header[data-memory-row]')).toBe(true);
    press(document.activeElement ?? popover(), 'ArrowDown');
    expect(document.activeElement?.getAttribute('data-testid')).toBe('memory-engine');
    press(document.activeElement ?? popover(), 'ArrowDown');
    expect(document.activeElement?.getAttribute('data-testid')).toBe('memory-language');
    press(document.activeElement ?? popover(), 'ArrowDown');
    expect(document.activeElement?.matches('header[data-memory-row]')).toBe(true);
    press(document.activeElement ?? popover(), 'ArrowDown');
    expect(document.activeElement?.getAttribute('data-testid')).toBe(`part-${STUB_PART}`);
    const row = need(document.body, `[data-testid="part-${STUB_PART}"]`);
    // the place button's menu lists the three places; a pick stores the place and moves the held part there now, the group’s switch stays
    click(button(row, 'place'));
    await until(() => {
      menuItem('VRAM');
    });
    click(menuItem('VRAM'));
    await until(() => {
      expect(queue.calls.load[0]).toEqual({ targets: [{ part: STUB_PART }], to: 'vram' });
    });
    expect(sets).toEqual([{ memory: { places: { [STUB_PART]: 'vram' } } }]);
    // [Shift]+[L] unloads everything; [L] loads nothing, the window has no «Усе в памʼять»
    press(popover(), 'KeyL');
    press(popover(), 'KeyL', { shiftKey: true });
    await until(() => {
      expect(queue.calls.unload).toEqual([{ targets: 'all', to: 'none' }]);
    });
    expect(queue.calls.load).toHaveLength(1);
    // [Enter] on the focused row presses its memory button: the part is out now, so it loads
    await until(() => {
      button(row, 'memory-load');
    });
    row.focus();
    press(row, 'Enter');
    await until(() => {
      expect(queue.calls.load[1]).toEqual({ targets: [{ part: STUB_PART }] });
    });
    press(popover(), 'KeyG');
    await until(() => {
      expect(document.body.querySelector('[data-testid="memory-popover"]')).toBeNull();
    });
    // [Alt]+[G] works from the prompt field too
    const field = need(document.body, 'textarea');
    field.focus();
    press(field, 'KeyG', { altKey: true });
    await until(() => {
      expect(popover()).not.toBeNull();
    });
  });

  it('the ?memory=1 key on the phone opens the window and leaves the address at once, the other parameters stay', async () => {
    setWidth(390);
    // the shell loads the page at `/?memory=1`: the key is in the search part, not in the router's hash
    window.history.replaceState(null, '', '/?memory=1&x=1');
    await openScene(sceneWithAbsentParts());
    await until(() => {
      expect(document.body.querySelector('[data-testid="memory-popover"]')).not.toBeNull();
    });
    expect(window.location.search).toBe('?x=1');
  });

  it('a row out of memory picks its place without loading, and «У памʼять» then goes to the place it chose', async () => {
    const scene = makeQueueScene();
    const { queue } = scene;
    queue.setMemory({
      parts: [
        fakeMemoryPart({
          key: STUB_PART,
          role: 'diffusion',
          name: 'Stub',
          sizeMb: 6900,
          where: 'vram',
          room: { needMb: 6900, freeMb: 1000, holders: [], canOffload: false },
        }),
      ],
    });
    const sets = recordSettings(queue);
    const { root } = await openScene(scene);
    await openWindow(root);
    const row = need(document.body, `[data-testid="part-${STUB_PART}"]`);
    expect(row.dataset.state).toBe(w().web.entities.memory.row.noRoomHere);
    click(button(row, 'place'));
    await until(() => {
      menuItem('RAM');
    });
    click(menuItem('RAM'));
    await until(() => {
      expect(sets).toEqual([{ memory: { places: { [STUB_PART]: 'ram' } } }]);
    });
    // a pick of a place loads nothing; the memory button does, and the studio reads the stored place
    expect(queue.calls.load).toEqual([]);
    click(button(row, 'memory-load'));
    await until(() => {
      expect(queue.calls.load).toEqual([{ targets: [{ part: STUB_PART }] }]);
    });
  });

  it('«У памʼять» stores nothing, and a held row’s pick stores the place and moves the part there now: the group’s switch stays on', async () => {
    const scene = makeQueueScene();
    const { queue } = scene;
    queue.setMemory({
      autoLoad: { ...queue.memory.autoLoad, diffusion: true },
      parts: queue.memory.parts.map((part) => ({
        ...part,
        state: 'absent' as const,
        place: null,
        auto: true,
      })),
    });
    const sets = recordSettings(queue);
    const { root } = await openScene(scene);
    await openWindow(root);
    const row = need(document.body, `[data-testid="part-${STUB_PART}"]`);
    click(button(row, 'memory-load'));
    await until(() => {
      expect(queue.calls.load).toEqual([{ targets: [{ part: STUB_PART }] }]);
    });
    expect(sets).toEqual([]);
    // the part is held now: a pick of RAM stores it and moves the part
    queue.setMemory({
      parts: queue.memory.parts.map((part) => ({
        ...part,
        state: 'loaded' as const,
        place: 'vram' as const,
        vramMb: 6900,
      })),
    });
    await until(() => {
      button(row, 'memory-unload');
    });
    click(button(row, 'place'));
    await until(() => {
      menuItem('RAM');
    });
    click(menuItem('RAM'));
    await until(() => {
      expect(queue.calls.load[1]).toEqual({ targets: [{ part: STUB_PART }], to: 'ram' });
    });
    expect(sets).toEqual([{ memory: { places: { [STUB_PART]: 'ram' } } }]);
  });

  it('a part a job holds can be moved, and its unload is refused', async () => {
    const scene = makeQueueScene();
    const { queue } = scene;
    queue.setMemory({
      parts: scene.queue.memory.parts.map((part) => ({
        ...part,
        use: { kind: 'job' as const, jobId: 'job_0000000001', loras: 0 },
      })),
    });
    recordSettings(queue);
    const { root } = await openScene(scene);
    await openWindow(root);
    const row = need(document.body, `[data-testid="part-${STUB_PART}"]`);
    // the unload is drawn with its reason and does nothing; a move goes through (it runs after the job)
    click(button(row, 'memory-unload'));
    click(button(row, 'place'));
    await until(() => {
      menuItem('RAM');
    });
    click(menuItem('RAM'));
    await until(() => {
      expect(queue.calls.load).toEqual([{ targets: [{ part: STUB_PART }], to: 'ram' }]);
    });
    expect(queue.calls.unload).toEqual([]);
  });

  it('acts on both files of a model with two diffusion files as one row, and draws «Усе з памʼяті» only while something is in memory', async () => {
    const second = 'StubUnet:fedcba9876543210';
    const scene = makeQueueScene();
    const { queue } = scene;
    const [stub] = queue.memory.parts;
    queue.setMemory({
      parts: [
        ...(stub === undefined ? [] : [{ ...stub, models: ['stub'] }]),
        fakeMemoryPart({
          key: second,
          role: 'diffusion',
          name: 'Stub',
          state: 'loaded',
          place: 'ram',
          ramMb: 6900,
        }),
      ],
    });
    const { root } = await openScene(scene);
    await openWindow(root);
    // one row, named once; its unload takes both keys
    expect(
      document.body.querySelectorAll(`[data-testid^="part-${STUB_PART.split(':')[0] ?? ''}:"]`),
    ).toHaveLength(1);
    click(button(need(document.body, `[data-testid="part-${STUB_PART}"]`), 'memory-unload'));
    await until(() => {
      expect(queue.calls.unload).toEqual([
        { targets: [{ part: STUB_PART }, { part: second }], to: 'none' },
      ]);
    });
    expect(document.body.querySelector('[data-testid="unload-all"]')).not.toBeNull();
    // nothing in memory: the foot's button is not drawn, and the window has no «Усе в памʼять»
    queue.setMemory({
      parts: queue.memory.parts.map((part) => ({ ...part, state: 'absent' as const, place: null })),
    });
    await until(() => {
      expect(document.body.querySelector('[data-testid="unload-all"]')).toBeNull();
    });
    expect(document.body.querySelector('[data-testid="load-all"]')).toBeNull();
  });

  it('a click on the switch in a group head flips the type’s auto-load with one settings.set', async () => {
    const scene = makeQueueScene();
    const { queue } = scene;
    const sets: unknown[] = [];
    const client = queue.client as unknown as Record<string, Record<string, unknown>>;
    client.settings = {
      ...client.settings,
      set: (input: { memory: { autoLoad: Record<string, boolean> } }) => {
        sets.push(input);
        queue.setMemory({ autoLoad: { ...queue.memory.autoLoad, ...input.memory.autoLoad } });
        return Promise.resolve({});
      },
    };
    const { root } = await openScene(scene);
    await openWindow(root);
    click(need(document.body, '[data-testid="group-mode"]'));
    await until(() => {
      expect(sets).toEqual([{ memory: { autoLoad: { diffusion: true } } }]);
    });
    const autoLoadOn = w().web.entities.memory.acts.autoLoad(w().common.sectionImageModels, true);
    // the press answers: a toast with «Скасувати», which is also a row of the history, and its undo flips the switch back
    await until(() => {
      expect(toasts().some((text) => text.startsWith(autoLoadOn))).toBe(true);
    });
    expect(useActStore().rows.map((row) => row.label)).toContain(autoLoadOn);
    click(toastButton(autoLoadOn));
    await until(() => {
      expect(sets.at(-1)).toEqual({ memory: { autoLoad: { diffusion: false } } });
    });
  });

  it("shows the engine's panel at the top and stops the engine by its one button, whoever started it", async () => {
    const scene = makeQueueScene();
    const { queue } = scene;
    const stops: number[] = [];
    const client = queue.client as unknown as Record<string, Record<string, unknown>>;
    client.system = {
      ...client.system,
      stopEngine: () => {
        stops.push(1);
        queue.setMemory({ engine: { state: 'stopped', absent: null, alert: null } });
        return Promise.resolve({ stopped: ['stub'] });
      },
    };
    const { root } = await openScene(scene);
    await openWindow(root);
    click(need(document.body, '[data-testid="memory-engine-act"]'));
    await until(() => {
      expect(stops).toEqual([1]);
      expect(
        need(document.body, '[data-testid="memory-engine-act"]').getAttribute('aria-label'),
      ).toBe(w().web.entities.memory.engine.start);
    });
  });
});
