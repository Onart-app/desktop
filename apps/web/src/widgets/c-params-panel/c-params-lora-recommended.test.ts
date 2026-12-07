import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import { useDraftStore } from '../../features/compose/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { fakeParamsStudio, loraEntry } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';
import { closeMenu } from './preset-menu-harness.ts';
import {
  cleanUp,
  menuRows,
  mountReady,
  openLoraMenu,
  pickRow,
  toastTexts,
  typePrompt,
  undoLastToast,
} from './test-harness.ts';

import type { ParamsStudio } from '../../testing/params-studio.ts';
import type { VueWrapper } from '@vue/test-utils';

afterEach(cleanUp);

const words = () => w().web.features.compose.loraRecommended;
const ROW = () => w().web.widgets.cParamsPanel.profile.loraRecommended;
const stated = <T>(value: T) => ({ value, source: 'file' as const });

/** A studio with an inked LoRA that states a strength, steps and a trigger word, one that states steps only, and a plain one. */
function studioWith(): ParamsStudio {
  const studio = fakeParamsStudio();
  studio.loras = [
    loraEntry('ink.safetensors', { label: 'ink' }),
    loraEntry('wash.safetensors', { label: 'wash' }),
    loraEntry('plain.safetensors', { label: 'plain' }),
  ];
  studio.recommended = {
    'ink.safetensors': {
      strength: stated(0.6),
      steps: stated(8),
      triggerWords: ['inkstyle'],
      triggerSource: 'file',
    },
    'wash.safetensors': { steps: stated(12) },
  };
  return studio;
}

/** Chooses LoRAs from the menu, in this order, and closes it. */
async function choose(wrapper: VueWrapper, ...labels: string[]): Promise<void> {
  await openLoraMenu(wrapper);
  await until(() => {
    expect(menuRows().length).toBeGreaterThan(1);
  });
  for (const label of labels) {
    await pickRow(label);
  }
  await closeMenu();
}

/** Opens the profile menu and presses the last row. */
async function pressRecommended(wrapper: VueWrapper): Promise<void> {
  await wrapper.get('[aria-label="Профілі"]').trigger('click');
  await pickRow(ROW());
  await flushPromises();
}

describe('«Рекомендовані налаштування LoRA»', () => {
  it('is a row of the profile menu only while the draft holds a LoRA', async () => {
    const { wrapper } = await mountReady(studioWith());
    await wrapper.get('[aria-label="Профілі"]').trigger('click');
    await until(() => {
      expect(menuRows().length).toBeGreaterThan(1);
    });
    expect(menuRows().map((row) => row.textContent)).not.toContain(ROW());
    await closeMenu();

    await choose(wrapper, 'ink');
    await wrapper.get('[aria-label="Профілі"]').trigger('click');
    const rows = menuRows().map((row) => row.textContent);
    expect(rows.at(-1)).toContain(ROW());
  });

  it('sets the LoRA’s strength, steps and trigger word once, and «Скасувати» puts the draft back whole', async () => {
    const { wrapper } = await mountReady(studioWith());
    const draft = useDraftStore();
    await choose(wrapper, 'ink');
    await typePrompt(wrapper, 'a fox');
    const before = { ...draft.$state };

    await pressRecommended(wrapper);
    await until(() => {
      expect(draft.prompt).toBe('a fox, inkstyle');
    });
    expect(draft.loras).toEqual([{ name: 'ink.safetensors', strength: 0.6 }]);
    expect(draft.steps).toBe(8);
    expect(toastTexts()).toEqual([
      words().applied(
        [words().fields.strength, words().fields.steps, words().fields.words].join(', '),
      ),
    ]);

    undoLastToast();
    await flushPromises();
    expect({ ...draft.$state }).toEqual(before);
  });

  it('adds no trigger word the prompt holds already, in any letter case', async () => {
    const { wrapper } = await mountReady(studioWith());
    const draft = useDraftStore();
    await choose(wrapper, 'ink');
    await typePrompt(wrapper, 'a fox in INKSTYLE');

    await pressRecommended(wrapper);

    await until(() => {
      expect(draft.steps).toBe(8);
    });
    expect(draft.prompt).toBe('a fox in INKSTYLE');
  });

  it('says so and changes nothing when the LoRA states nothing', async () => {
    const { wrapper } = await mountReady(studioWith());
    const draft = useDraftStore();
    await choose(wrapper, 'plain');
    const before = { ...draft.$state };

    await pressRecommended(wrapper);

    expect(toastTexts()).toEqual([words().none]);
    expect({ ...draft.$state }).toEqual(before);
  });

  it('leaves a setting alone and names it when the chosen LoRAs state different values', async () => {
    const { wrapper } = await mountReady(studioWith());
    const draft = useDraftStore();
    await choose(wrapper, 'ink', 'wash');
    const steps = draft.steps;

    await pressRecommended(wrapper);

    expect(draft.steps).toBe(steps);
    expect(draft.loras[0]?.strength).toBe(0.6);
    expect(toastTexts()[0]).toContain(words().disagree(words().fields.steps));
  });
});
