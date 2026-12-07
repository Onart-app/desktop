import { describe, expect, it, vi } from 'vitest';

import { useNetworkHarness } from './network-harness.ts';
import { idleSlider, openMemory, press } from './settings-memory-harness.ts';
import { find, onPage } from './settings-harness.ts';
import { w } from '../shared/i18n/index.ts';
import { fakeMemoryPart } from '../testing/fake-memory.ts';
import { llmModel, QWEN_ID } from '../testing/llm-catalog.ts';
import {
  ENCODER,
  ENCODER_ON_CPU,
  MEMORY,
  VAE,
  memoryStudio,
} from '../testing/memory-settings-studio.ts';
import { until } from '../testing/until.ts';

useNetworkHarness();

const notSaved = (): string => w().web.entities.memory.acts.notSaved;

const click = (element: HTMLElement): void => {
  element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
};

/** Types minutes into an idle slider as the user does: Enter opens its field, Enter commits. */
async function typeIdle(testid: string, minutes: string): Promise<void> {
  press(idleSlider(testid), 'Enter');
  await until(() => {
    expect(document.querySelector(`[data-testid="${testid}"] input`)).not.toBeNull();
  });
  const field = onPage(`[data-testid="${testid}"] input`) as HTMLInputElement;
  field.value = minutes;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  press(field, 'Enter');
}

/** The labels of the menu open on the page. */
const menuLabels = (): string[] =>
  [...document.querySelectorAll('.c-menu__label')].map((label) => label.textContent.trim());

describe('«Автоматично завантажувати» in «Застосунок»', () => {
  it('sends one settings.set per switch, puts a refused one back with «Не збережено», and each idle slider takes a typed number of minutes bounded by the other cell, its last step being «Ніколи»', async () => {
    const memory = memoryStudio();
    await openMemory(memory.base);
    const diffusion = onPage('[data-testid="memory-auto-diffusion-switch"]');
    expect(diffusion.getAttribute('aria-checked')).toBe('false');
    click(diffusion);
    await until(() => {
      expect(
        onPage('[data-testid="memory-auto-diffusion-switch"]').getAttribute('aria-checked'),
      ).toBe('true');
    });
    expect(memory.sets).toEqual([{ autoLoad: { diffusion: true } }]);

    memory.refuseNextSet();
    click(onPage('[data-testid="memory-auto-llm-switch"]'));
    await until(() => {
      expect(document.querySelector('.c-toast')?.textContent).toContain(notSaved());
    });
    expect(onPage('[data-testid="memory-auto-llm-switch"]').getAttribute('aria-checked')).toBe(
      'false',
    );

    // an idle time is saved 300 ms after its last move: the wait runs on a fake clock
    vi.useFakeTimers();
    // a typed number between the slider's steps is sent as it is, under its own key only
    await typeIdle('memory-idle-out', '45');
    await until(() => {
      expect(memory.sets.at(-1)).toEqual({ idleOutMinutes: 45 });
    });
    // a typed number past the other cell's time goes to that time
    await typeIdle('memory-idle-to-ram', '99');
    await until(() => {
      expect(memory.sets.at(-1)).toEqual({ idleToRamMinutes: 45 });
    });
    // the last step is «Ніколи»
    press(idleSlider('memory-idle-out'), 'End');
    await until(() => {
      expect(memory.sets.at(-1)).toEqual({ idleOutMinutes: null });
    });
  });
});

describe('the places of the parts', () => {
  const chip = (key: string): HTMLElement => onPage(`[data-testid="memory-place-${key}"]`);
  const all = (): HTMLElement => onPage('[data-testid="memory-places-all"]');
  /** The segmented's lit choices (none while the parts differ). */
  const lit = (): string[] =>
    [...all().querySelectorAll<HTMLElement>('button[aria-pressed="true"]')].map((item) =>
      item.textContent.trim(),
    );
  const pickRow = (label: string): void => {
    click(
      [...document.querySelectorAll<HTMLElement>('.c-menu__item')].find(
        (item) => item.querySelector('.c-menu__label')?.textContent.trim() === label,
      ) ?? document.body,
    );
  };
  /** Presses a chip and waits for its menu. */
  const openChip = async (key: string): Promise<void> => {
    click(chip(key));
    await until(() => {
      expect(menuLabels().length).toBeGreaterThan(0);
    });
  };
  const ready = async (key = ENCODER): Promise<void> => {
    await until(() => {
      expect(find(`[data-testid="memory-place-${key}"]`)).not.toBeNull();
    });
  };

  it('a chip’s menu places one part with one settings.set and the segmented then reads none; a pick of the segmented places every group and clears the parts', async () => {
    const memory = memoryStudio();
    await openMemory(memory.base);
    await ready();
    expect(lit()).toEqual([w().common.auto]);
    await openChip(ENCODER);
    pickRow('RAM');
    await until(() => {
      expect(memory.sets).toEqual([{ places: { [ENCODER]: 'ram' } }]);
    });
    await until(() => {
      expect(lit()).toEqual([]);
      // the studio holds the pick (its echo reached the page), so the next pick names the part's place to clear
      expect(memory.base.settings.memory?.places).toEqual({ [ENCODER]: 'ram' });
    });

    click(
      [...all().querySelectorAll<HTMLElement>('button')].find(
        (item) => item.textContent.trim() === 'VRAM',
      ) ?? document.body,
    );
    await until(() => {
      // the part's own place is named too: the history's undo brings it back
      expect(memory.sets.at(-1)).toEqual({
        groupWhere: { diffusion: 'vram', llm: 'vram', aux: 'vram' },
        places: { [ENCODER]: null },
      });
      expect(lit()).toEqual(['VRAM']);
    });
  });

  it('a chip works with its group’s switch on or off and writes only the place', async () => {
    const memory = memoryStudio();
    memory.base.settings = {
      ...memory.base.settings,
      memory: { ...MEMORY, autoLoad: { diffusion: true, llm: true, aux: true } },
    };
    await openMemory(memory.base);
    await ready();
    await openChip(ENCODER);
    pickRow('VRAM');
    await until(() => {
      expect(memory.sets).toEqual([{ places: { [ENCODER]: 'vram' } }]);
    });
  });

  it('offers a text encoder that may run on the processor four places: VRAM → «Процесор» → VRAM reads VRAM again, its place kept under its key on the video card', async () => {
    const memory = memoryStudio([], { cpuAllowed: true, models: ['qwen'] });
    await openMemory(memory.base);
    await ready();
    await openChip(ENCODER);
    pickRow('Процесор');
    await until(() => {
      expect(memory.base.settings.devices.textEncoder).toEqual({ qwen: 'cpu' });
    });
    // «Процесор» writes no place
    expect(memory.sets).toEqual([]);
    expect(memory.deviceSets).toEqual([{ textEncoder: { qwen: 'cpu' } }]);
    await until(() => {
      expect(find(`[data-testid="memory-place-${ENCODER_ON_CPU}"]`)).not.toBeNull();
    });

    // back to the video card: one settings.set with the device and the place, under the key the video card computes it with
    await openChip(ENCODER_ON_CPU);
    pickRow('VRAM');
    await until(() => {
      expect(memory.base.settings.devices.textEncoder).toEqual({});
    });
    expect(memory.deviceSets.at(-1)).toEqual({ textEncoder: { qwen: 'gpu' } });
    expect(memory.sets).toEqual([{ places: { [ENCODER]: 'vram' } }]);
    await until(() => {
      expect(find(`[data-testid="memory-place-${ENCODER}"]`)).not.toBeNull();
    });
  });

  it('offers the assistant «Частково» while its header gives a layer count: it writes the place VRAM and half the layers, a slider then shows them, and every other place takes the number back', async () => {
    const helper = fakeMemoryPart({ key: 'llm', role: 'llm', name: 'Qwen', models: [] });
    const memory = memoryStudio([helper]);
    memory.base.settings = {
      ...memory.base.settings,
      llm: {
        ...memory.base.settings.llm,
        source: 'studio',
        local: { active: QWEN_ID, models: {} },
      },
    };
    const client = memory.base.gallery.studio.client as unknown as Record<
      string,
      Record<string, unknown>
    >;
    memory.base.gallery.studio.client = {
      ...client,
      llm: {
        ...client.llm,
        installed: () => Promise.resolve({ models: [llmModel(QWEN_ID, { layers: 32 })] }),
      },
    } as unknown as typeof memory.base.gallery.studio.client;
    await openMemory(memory.base);
    await ready('llm');
    expect(find('[data-testid="memory-layers"]')).toBeNull();
    await openChip('llm');
    expect(menuLabels()).toContain(w().web.entities.memory.view.partial);
    pickRow('Частково');
    await until(() => {
      expect(memory.sets).toEqual([{ places: { llm: 'vram' } }]);
      expect(memory.llmSets).toEqual([{ local: { models: { [QWEN_ID]: { gpuLayers: 16 } } } }]);
    });
    // the studio holds the number once its echo arrives: the slider reads it
    memory.base.settings = {
      ...memory.base.settings,
      llm: {
        ...memory.base.settings.llm,
        local: { active: QWEN_ID, models: { [QWEN_ID]: { gpuLayers: 16 } } },
      },
    };
    memory.base.gallery.studio.emit({
      id: 1900,
      type: 'settings.changed',
      at: '2026-10-24T10:00:00.000Z',
      data: structuredClone(memory.base.settings),
    });
    await until(() => {
      expect(onPage('[data-testid="memory-layers"]').textContent).toContain(
        w().web.widgets.cSettingsMemory.layersFact(16, 32),
      );
    });
    await openChip('llm');
    pickRow('Авто');
    await until(() => {
      expect(memory.llmSets.at(-1)).toEqual({
        local: { models: { [QWEN_ID]: { gpuLayers: null } } },
      });
    });
  });

  it('puts a refused pick back with «Не збережено»', async () => {
    const memory = memoryStudio();
    await openMemory(memory.base);
    await ready(VAE);
    memory.refuseNextSet();
    await openChip(VAE);
    pickRow('RAM');
    await until(() => {
      expect(document.querySelector('.c-toast')?.textContent).toContain(notSaved());
    });
    // the refused pick is not held: the segmented still reads «Авто» for every part
    expect(lit()).toEqual([w().common.auto]);
  });
});
