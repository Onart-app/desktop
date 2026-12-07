import { afterEach, describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { stubInfo } from '../../testing/fake-models.ts';
import { frameFixture, modelInfoFixture } from '../../testing/fixtures.ts';
import { A, B, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { until } from '../../testing/until.ts';
import { mounted, press, text } from './test-dom.ts';
import { mountPreview } from './test-harness.ts';

import type { ModelInfo } from '@onart/contracts';

afterEach(() => {
  for (const wrapper of mounted.splice(0)) {
    wrapper.unmount();
  }
});

/** The comparison of A and B, drawn. */
async function compared() {
  const studio = fakePreviewStudio();
  const view = mountPreview(studio.client, A, PREVIEW_IDS, { againstId: B });
  mounted.push(view.wrapper);
  await until(() => {
    expect(view.wrapper.find('[data-testid="preview-compare-row-model"]').exists()).toBe(true);
  });
  return { studio, ...view };
}

describe('how a comparison ends', () => {
  it('gives each side its star and its trash; the trash ends the comparison with the other side shown alone', async () => {
    const { wrapper, studio } = await compared();
    const sideB = wrapper.find('[data-testid="preview-votes-b"]');
    await sideB.find('button[aria-label="Додати в обране"]').trigger('click');
    expect(studio.calls.favorite).toHaveBeenCalledWith({ ids: [B], favorite: true });

    await sideB.find('button[aria-label="У кошик"]').trigger('click');
    await until(() => {
      expect(studio.calls.trash).toHaveBeenCalledWith({ ids: [B] });
    });
    expect(wrapper.emitted('open')).toEqual([[A]]);

    await wrapper
      .find('[data-testid="preview-votes-a"]')
      .find('button[aria-label="У кошик"]')
      .trigger('click');
    await until(() => {
      expect(studio.calls.trash).toHaveBeenCalledWith({ ids: [A] });
    });
    expect(wrapper.emitted('open')?.at(-1)).toEqual([B]);
  });

  it('shows a side alone on 1 and 2, and does nothing else', async () => {
    const { wrapper, studio } = await compared();
    press('Digit2');
    expect(wrapper.emitted('open')).toEqual([[B]]);
    press('Digit1');
    expect(wrapper.emitted('open')).toEqual([[B], [A]]);
    expect(studio.calls.trash).not.toHaveBeenCalled();
    expect(studio.calls.favorite).not.toHaveBeenCalled();
    expect(wrapper.emitted('close')).toBeUndefined();
  });

  it('gives a side its own menu on a right click, acting on that side’s frame', async () => {
    const { wrapper, studio } = await compared();
    await wrapper.find('[data-testid="preview-against-image"]').trigger('contextmenu');
    await until(() => {
      expect(document.querySelector('[role="menu"]')).not.toBeNull();
    });
    const rows = [...document.querySelectorAll<HTMLElement>('[role="menu"] [aria-label]')];
    const likeB = rows.find((row) => row.getAttribute('aria-label') === 'Подобається');
    likeB?.click();
    await until(() => {
      expect(studio.calls.vote).toHaveBeenCalledWith({ ids: [B], vote: 'like' });
    });
  });
});

describe('the comparison panel', () => {
  it("each column's «Застосувати параметри» hands over its own frame, and each frame has its own votes", async () => {
    const studio = fakePreviewStudio();
    const { wrapper, intents } = mountPreview(studio.client, A, PREVIEW_IDS, { againstId: B });
    mounted.push(wrapper);
    await until(() => {
      expect(wrapper.find('[data-testid="preview-compare-row-model"]').exists()).toBe(true);
    });
    // the same fixture twice: every row is equal, so dim
    expect(
      wrapper.find('[data-testid="preview-compare-row-model"]').attributes('data-differs'),
    ).toBe('false');
    await wrapper.find('[data-testid="preview-apply-b"]').trigger('click');
    expect(intents).toEqual([{ kind: 'params', id: B }]);
    await wrapper.find('[data-testid="preview-apply-a"]').trigger('click');
    expect(intents.at(-1)).toEqual({ kind: 'params', id: A });

    expect(wrapper.find('[data-testid="preview-votes-a"]').attributes('aria-label')).toBe(
      w().web.widgets.cPreview.ratingOf('A'),
    );
    await wrapper
      .find('[data-testid="preview-votes-b"]')
      .find('button[aria-label="Подобається"]')
      .trigger('click');
    expect(studio.calls.vote).toHaveBeenCalledWith({ ids: [B], vote: 'like' });
  });

  it('takes the keys that act on the open frame and does nothing: Del trashes neither frame and the comparison stays open', async () => {
    const studio = fakePreviewStudio();
    const { wrapper, intents } = mountPreview(studio.client, A, PREVIEW_IDS, { againstId: B });
    mounted.push(wrapper);
    await until(() => {
      expect(wrapper.find('[data-testid="preview-compare-row-model"]').exists()).toBe(true);
    });
    press('Delete');
    press('KeyA');
    press('KeyP');
    expect(studio.calls.trash).not.toHaveBeenCalled();
    expect(studio.calls.vote).not.toHaveBeenCalled();
    expect(intents).toEqual([]);
    expect(wrapper.emitted('open')).toBeUndefined();
    expect(wrapper.emitted('close')).toBeUndefined();
  });
});

describe('a frame asked again on another model', () => {
  it('keeps each head to its tag and the file name, and names the model of each frame in the parameters below', async () => {
    const studio = fakePreviewStudio();
    // B was drawn by a model the list does not name: its row falls back to the model's id
    studio.frames.set(B, frameFixture(B, { model: 'stub', of: A }));
    const { wrapper } = mountPreview(studio.client, A, PREVIEW_IDS, { againstId: B });
    mounted.push(wrapper);
    await until(() => {
      expect(text(wrapper, 'preview-compare-row-model')).toContain('stub');
    });

    expect(text(wrapper, 'preview-compare-row-model')).toContain('Qwen-Image 2.1');
    for (const side of ['a', 'b']) {
      expect(text(wrapper, `preview-compare-head-${side}`)).not.toMatch(/Qwen-Image|stub/);
    }
  });

  it('opens against the frame it repeats from its menu', async () => {
    const studio = fakePreviewStudio();
    studio.frames.set(A, frameFixture(A, { of: B }));
    const view = mountPreview(studio.client, A, PREVIEW_IDS);
    mounted.push(view.wrapper);
    await until(() => {
      expect(view.wrapper.find('[data-testid="preview-prompt"]').exists()).toBe(true);
    });
    const label = w().web.features.frameActions.rows.compareOriginal;
    const rowLabelled = () =>
      [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((row) =>
        row.textContent.includes(label),
      );

    await view.wrapper.find('[data-testid="preview-image"]').trigger('contextmenu');
    await until(() => {
      expect(rowLabelled()).toBeDefined();
    });
    rowLabelled()?.click();
    await until(() => {
      expect(view.wrapper.emitted('open')).toEqual([[A, B]]);
    });
  });
});

describe('the viewer’s «Той самий кадр на іншій моделі»', () => {
  const label = w().web.features.frameActions.rows.otherModel;
  const rows = () => [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  const rowLabelled = (words: string) => rows().find((row) => row.textContent.includes(words));

  /** The viewer on A with the right-click menu open. */
  async function menuOnA(models?: ModelInfo[]) {
    const studio = fakePreviewStudio(models === undefined ? {} : { models });
    const view = mountPreview(studio.client, A, PREVIEW_IDS);
    mounted.push(view.wrapper);
    await until(() => {
      expect(view.wrapper.find('[data-testid="preview-prompt"]').exists()).toBe(true);
    });
    await view.wrapper.find('[data-testid="preview-image"]').trigger('contextmenu');
    await until(() => {
      expect(rowLabelled(label)).toBeDefined();
    });
    return view;
  }

  it('opens the other installed models and sends the pick as an intent, the frame’s own model left out', async () => {
    const { intents } = await menuOnA([modelInfoFixture(), stubInfo()]);
    rowLabelled(label)?.click();
    await until(() => {
      expect(rowLabelled(stubInfo().name)).toBeDefined();
    });
    expect(rowLabelled(modelInfoFixture().name)).toBeUndefined();

    rowLabelled(stubInfo().name)?.click();
    expect(intents).toEqual([{ kind: 'on-model', id: A, model: stubInfo().id }]);
  });

  it('stands disabled with its reason when no other model is installed, and opens nothing', async () => {
    const { intents } = await menuOnA();
    const row = rowLabelled(label);

    expect(row?.getAttribute('aria-disabled')).toBe('true');
    expect(row?.textContent).toContain(w().web.features.frameActions.noOtherModelMeta);
    row?.click();
    expect(rows().filter((one) => one.textContent.includes(stubInfo().name))).toEqual([]);
    expect(intents).toEqual([]);
  });
});
