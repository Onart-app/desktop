import { describe, expect, it } from 'vitest';

import { BF16, fakeModelsStudio, INT4, INT8, QWEN } from '../testing/models-studio.ts';
import { click } from './gallery-harness.ts';
import { fileRow, openSection, useModelsHarness } from './models-harness.ts';
import { until } from '../testing/until.ts';

useModelsHarness();

const variantsSet = (variant: string | null) => ({
  models: { variants: { [QWEN]: { diffusion: variant } } },
});
/** The variant of the diffusion role whose row stands as the chosen one. */
const chosen = (): string | undefined =>
  [BF16, INT8, INT4].find((id) => fileRow('diffusion', id).getAttribute('aria-checked') === 'true');

describe('a row is the choice', () => {
  it('sends nothing for the row that is chosen already and one call for another', async () => {
    const m = await openSection(fakeModelsStudio());
    expect(chosen()).toBe(INT8);
    // chosen by the studio, not stored: a press on another row is a pick of its own
    click(fileRow('diffusion', INT4));
    await until(() => {
      expect(m.studio.settings.models.variants).toEqual({ [QWEN]: { diffusion: INT4 } });
    });
    expect(chosen()).toBe(INT4);
    click(fileRow('diffusion', INT4));
    expect(m.studio.sets).toEqual([variantsSet(INT4)]);
  });

  it('lets the latest pick win when an earlier call fails after it', async () => {
    const m = await openSection(fakeModelsStudio());
    const releaseFirst = m.studio.holdSet();
    m.studio.refuseNextSet({ code: 'INVALID_INPUT', message: 'no' });
    click(fileRow('diffusion', BF16));
    const releaseRest = m.studio.holdSet();
    await until(() => {
      expect(chosen()).toBe(BF16);
    });
    click(fileRow('diffusion', INT4));
    await until(() => {
      expect(chosen()).toBe(INT4);
    });
    releaseFirst();
    await new Promise((resolve) => setTimeout(resolve, 20));
    // the first call was refused, the newer pick still shows
    expect(chosen()).toBe(INT4);
    releaseRest();
    await until(() => {
      expect(m.studio.settings.models.variants).toEqual({ [QWEN]: { diffusion: INT4 } });
    });
    expect(chosen()).toBe(INT4);
  });
});
