import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeMemoryPart, STUB_PART } from '../testing/fake-memory.ts';
import { makeQueueScene } from '../testing/queue-scene.ts';
import { until } from '../testing/until.ts';
import { click, need } from './gallery-harness.ts';
import { installMemoryHooks, openScene, openWindow } from './memory-harness.ts';

import type { MemoryPart } from '@onart/contracts';

installMemoryHooks();

const ENCODER = 'TextEnc:1111111111111111';
const VAE = 'Vae:2222222222222222';

/** The window's parts in every state: the diffusion part (held in VRAM), an encoder and a VAE out of memory. */
function partsOf(over: Partial<Record<'stub' | 'encoder' | 'vae', Partial<MemoryPart>>> = {}) {
  return [
    fakeMemoryPart({
      key: STUB_PART,
      role: 'diffusion',
      name: 'Stub',
      state: 'loaded',
      place: 'vram',
      vramMb: 6900,
      ...over.stub,
    }),
    fakeMemoryPart({
      key: ENCODER,
      role: 'textEncoder',
      name: 'Кодувальник тексту',
      sizeMb: 8900,
      ...over.encoder,
    }),
    fakeMemoryPart({ key: VAE, role: 'vae', name: 'VAE', sizeMb: 600, ...over.vae }),
  ];
}

/** A block of the window by its test id. */
const block = (testid: string): HTMLElement => need(document.body, `[data-testid="${testid}"]`);

describe('the memory window keeps one shape', () => {
  it('tells a stopped engine’s exit, the frames that wait and the way out in the engine block alone', async () => {
    const scene = makeQueueScene();
    const { queue } = scene;
    queue.setMemory({
      parts: partsOf({ encoder: { neededBy: 3 } }),
      engine: {
        state: 'stopped',
        absent: null,
        alert: { by: 'cuda', waiting: 3, at: '2026-10-17T10:00:00.000Z' },
      },
    });
    const { root } = await openScene(scene);
    await openWindow(root);
    const engine = block('memory-engine');
    expect(engine.textContent).toContain(w().web.entities.memory.engine.exit.cuda);
    // the way out is the foot's, not the engine's row
    expect(engine.querySelector('[data-testid="block-link"]')).toBeNull();
    expect(need(document.body, '[data-testid="load-needed"]').textContent.trim()).toBe(
      w().common.neededToMemory,
    );
    expect(need(engine, '.c-memory-block__icon_danger')).toBeTruthy();
    // the part the frames need says so on its own line
    expect(block(`part-${ENCODER}`).textContent).toContain(
      w().web.entities.memory.row.neededByQueue,
    );
  });

  it('opens with the head «Engines», no switch at it, above the diffusion row and the language row, which has no start button', async () => {
    const scene = makeQueueScene();
    scene.queue.setMemory({ parts: partsOf() });
    const { root } = await openScene(scene);
    await openWindow(root);
    const group = block(`group-${w().web.entities.memory.engines.title}`);
    expect(group.querySelector('[data-testid="group-mode"]')).toBeNull();
    expect(group.querySelector('[role="switch"]')).toBeNull();
    const rows = [...group.querySelectorAll('[data-memory-row]')].map((row) =>
      row.getAttribute('data-testid'),
    );
    expect(rows).toEqual([null, 'memory-engine', 'memory-language']);
    expect(group.querySelector('[data-testid="memory-engine-act"]')).not.toBeNull();
    expect(group.querySelector('[data-testid="memory-language-act"]')).toBeNull();
    expect(group.querySelector('[data-testid="memory-language-settings"]')).not.toBeNull();
  });

  it('gives a part that runs on the CPU only no place button, its memory act alone', async () => {
    const scene = makeQueueScene();
    scene.queue.setMemory({ parts: partsOf({ encoder: { device: 'cpu', where: 'ram' } }) });
    const { root } = await openScene(scene);
    await openWindow(root);
    const cpu = block(`part-${ENCODER}`);
    expect(cpu.querySelector('[data-testid="place"]')).toBeNull();
    expect(cpu.querySelector('[data-memory-action]')).not.toBeNull();
    expect(block(`part-${VAE}`).querySelector('[data-testid="place"]')).not.toBeNull();
  });

  it('says the memory in use in each ring and names the programs in the ring’s card, not in a line of the window', async () => {
    const scene = makeQueueScene();
    scene.queue.setMemory({
      parts: partsOf(),
      gpu: {
        totalMb: 24_576,
        freeMb: 500,
        utilizationPct: 7,
        onartMb: 0,
        foreign: [{ pid: 41, name: 'llama-server.exe', mb: 23_000 }],
        othersMb: 24_000,
        holders: [{ who: 'others', mb: 24_000, names: ['llama-server.exe'] }],
      },
      ram: {
        totalMb: 65_536,
        freeMb: 1024,
        onartMb: 3174,
        modelsMb: 2458,
        othersMb: 61_338,
        unclaimedMb: 0,
        oursFrom: 'processes',
        holders: [
          { who: 'ours', mb: 3174, names: ['node.exe'] },
          { who: 'others', mb: 61_338, names: ['chrome.exe', 'Code.exe'] },
        ],
        processes: [],
        others: [
          { pid: 51, name: 'chrome.exe', mb: 900 },
          { pid: 52, name: 'chrome.exe', mb: 800 },
          { pid: 53, name: 'Code.exe', mb: 700 },
        ],
      },
    });
    const { root } = await openScene(scene);
    await openWindow(root);
    const cards = (): string[] =>
      [...document.body.querySelectorAll('[data-hover-card]')].map((card) => card.textContent);
    const card = w().web.entities.memory.card;
    expect(need(document.body, '[data-testid="ring-vram"]').getAttribute('aria-label')).toBe(
      card.inUse('VRAM', 97),
    );
    expect(need(document.body, '[data-testid="ring-ram"]').getAttribute('aria-label')).toBe(
      card.inUse('RAM', 98),
    );
    expect(cards()).toEqual([]);
    click(need(document.body, '[data-testid="ring-vram"]'));
    await until(() => {
      expect(cards().join()).toContain('llama-server.exe');
    });
    click(need(document.body, '[data-testid="ring-ram"]'));
    await until(() => {
      expect(cards().join()).toContain(`chrome.exe${card.times(2)}`);
    });
  });

  it('closes a ring’s card on Esc before the window, and a press on the card leaves the window open', async () => {
    const scene = makeQueueScene();
    scene.queue.setMemory({ parts: partsOf() });
    const { root } = await openScene(scene);
    await openWindow(root);
    const cardNow = (): Element | null => document.body.querySelector('[data-hover-card]');
    const windowNow = (): Element | null =>
      document.body.querySelector('[data-testid="memory-popover"]');
    click(need(document.body, '[data-testid="ring-ram"]'));
    await until(() => {
      expect(cardNow()).not.toBeNull();
    });
    // a press on the card is the card's: the window stays
    cardNow()?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(windowNow()).not.toBeNull();
    const key = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    need(document.body, '[data-testid="memory-popover"]').dispatchEvent(key);
    await until(() => {
      expect(cardNow()).toBeNull();
    });
    expect(windowNow()).not.toBeNull();
  });
});
