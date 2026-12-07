import { afterEach, describe, expect, it, vi } from 'vitest';

import { useDraftStore } from '../../features/compose/index.ts';
import { useShellStore } from '../../features/shell-layout/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { carryIds } from '../../testing/carry.ts';
import { refusal } from '../../testing/fake-refusal.ts';
import { frameFixture, importedFixture } from '../../testing/fixtures.ts';
import { studioWithFrames } from '../../testing/frames-studio.ts';
import { until } from '../../testing/until.ts';
import { A, B, C, D, cleanUp, mountReady, toastTexts } from './test-harness.ts';

afterEach(() => {
  cleanUp();
  vi.unstubAllGlobals();
});

/** The studio of the two generated frames A and B, plus an imported C and a cut-out D (its original is not in the studio: it stands on its own record). */
function studioWithEveryKind() {
  const studio = studioWithFrames();
  studio.frames.set(C, importedFixture(C));
  studio.frames.set(D, frameFixture(D, { mode: 'cutout' }));
  return studio;
}

describe('«Згенерувати ще раз»', () => {
  it('sends one generation per frame that has parameters, as many new seeds as the panel’s count says, and leaves the panel alone', async () => {
    const studio = studioWithEveryKind();
    const { store } = await mountReady(studio);
    const draft = useDraftStore();
    draft.count = 4;
    const before = { ...draft.$state };

    store.emit({ kind: 'variants', ids: [A, C, B, D] });
    await until(() => {
      expect(studio.submitted).toHaveLength(3);
    });

    for (const request of studio.submitted) {
      expect(request).toMatchObject({ model: 'stub', prompt: 'a fox', seeds: { count: 4 } });
    }
    expect(draft.$state).toEqual(before);
  });

  it('says so and sends nothing when no frame of the selection has parameters', async () => {
    const studio = studioWithEveryKind();
    const { store } = await mountReady(studio);

    store.emit({ kind: 'variants', ids: [C] });
    await until(() => {
      expect(toastTexts()).toHaveLength(1);
    });
    expect(studio.submitted).toEqual([]);
  });

  it('is what frames dropped on the «Згенерувати» button do', async () => {
    const studio = studioWithEveryKind();
    const { wrapper } = await mountReady(studio);

    const carry = carryIds([A, B]);
    await until(() => {
      expect(wrapper.find('.c-params-panel__generate-zone .c-drop-zone__target').exists()).toBe(
        true,
      );
    });
    carry.over(wrapper.get('.c-params-panel__generate-zone .c-drop-zone__target').element);
    carry.release();
    await until(() => {
      expect(studio.submitted).toHaveLength(2);
    });
  });

  it('sends nothing when the frame’s model has no engine to run on', async () => {
    const studio = studioWithEveryKind();
    const list = studio.client.models.list.bind(studio.client.models);
    vi.spyOn(studio.client.models, 'list').mockImplementation(async (input) =>
      (await list(input)).map((model) => ({ ...model, engine: 'comfy' })),
    );
    vi.spyOn(studio.client.environment, 'status').mockResolvedValue({ state: 'not-installed' });
    const { store } = await mountReady(studio);

    store.emit({ kind: 'variants', ids: [A] });
    await until(() => {
      expect(
        toastTexts().some((text) => text.startsWith(w().web.shared.lib.engineWords.engineMissing)),
      ).toBe(true);
    });
    expect(studio.submitted).toEqual([]);
  });

  it('tells the user when the studio bent the request, as a refine does', async () => {
    const studio = studioWithEveryKind();
    const { store } = await mountReady(studio);
    const submit = studio.client.generate.submit.bind(studio.client.generate);
    vi.spyOn(studio.client.generate, 'submit').mockImplementation(async (input) => ({
      ...(await submit(input)),
      warnings: ['The size 5000×100 is outside the model’s tested range'],
    }));

    store.emit({ kind: 'variants', ids: [A] });
    await until(() => {
      expect(toastTexts()).toContain(w().web.entities.frame.submit.bent);
    });
  });

  it('names what went and the file that stopped the rest, and the phone follows to the gallery', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('max-width'),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const studio = studioWithEveryKind();
    const { store } = await mountReady(studio);
    const shell = useShellStore();
    shell.tab = 'params';
    const submit = studio.client.generate.submit.bind(studio.client.generate);
    let calls = 0;
    vi.spyOn(studio.client.generate, 'submit').mockImplementation((input) => {
      calls += 1;
      return calls === 1
        ? submit(input)
        : Promise.reject(
            refusal({
              code: 'CONFLICT',
              reason: 'model-files',
              details: {
                model: 'stub',
                files: [{ role: 'diffusion', variant: 'int4', name: 'stub_int4.safetensors' }],
              },
            }),
          );
    });

    store.emit({ kind: 'variants', ids: [A, B] });
    await until(() => {
      expect(toastTexts()).toContain(
        w().web.entities.modelFiles.sentOf(
          '1',
          '2',
          w().web.shared.lib.engineWords.modelFilesMissingText(w().common.modelNoun),
        ),
      );
    });
    expect(shell.tab).toBe('gallery');
  });
});
