import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import { useDraftStore } from '../../features/compose/index.ts';
import { useShellStore } from '../../features/shell-layout/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { carryIds } from '../../testing/carry.ts';
import { refusal } from '../../testing/fake-refusal.ts';
import { frameFixture } from '../../testing/fixtures.ts';
import { setHost } from '../../testing/host.ts';
import { fakeParamsStudio, holdFrames, loraEntry } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';
import {
  A,
  B,
  C,
  D,
  badgeOf,
  cleanUp,
  menuRows,
  mountReady,
  openLoraMenu,
  pressGenerate,
  promptField,
  refLabels,
  toastTexts,
  typePrompt,
  undoLastToast,
} from './test-harness.ts';

afterEach(() => {
  cleanUp();
  vi.unstubAllGlobals();
  setHost('localhost');
});

/** The window is phone-sized (the media query for a narrow width matches). */
function narrowWindow(): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('max-width'),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

/** A studio of frames A and B whose first frame has a style, and whose submit is refused for a missing model file. */
function studioWithMissingFile() {
  const studio = holdFrames(fakeParamsStudio(), [A, B, C, D]);
  vi.spyOn(studio.client.generate, 'submit').mockRejectedValue(
    refusal({
      code: 'CONFLICT',
      reason: 'model-files',
      details: {
        model: 'qwen-image-2.1',
        files: [{ role: 'diffusion', variant: 'int4', name: 'qwen_int4.safetensors' }],
      },
    }),
  );
  return studio;
}

/** The toast whose text starts with the missing file's words, and whether it carries a button. */
const fileToastButton = (): boolean =>
  [...document.body.querySelectorAll('.c-toast')]
    .find((toast) => toast.textContent.includes('Бракує файлу моделі'))
    ?.querySelector('button') != null;

describe('what only the PC may do follows the device, not the window width', () => {
  it('draws the toast of another device without the button, whatever its window width', async () => {
    setHost('192.168.1.7');
    const { wrapper } = await mountReady(studioWithMissingFile());
    await typePrompt(wrapper, 'лисиця');
    pressGenerate();
    await until(() => {
      expect(
        toastTexts().some((text) =>
          text.startsWith(w().web.shared.lib.engineWords.modelFilesMissing),
        ),
      ).toBe(true);
    });
    expect(fileToastButton()).toBe(false);
    // the same fact, and why there is no button
    expect(toastTexts().some((text) => text.endsWith(`. ${w().common.pcOnly}`))).toBe(true);
  });

  it('draws the LoRA menu of another device without «Відкрити теку», which only the PC can do', async () => {
    const studio = fakeParamsStudio();
    studio.loras = [loraEntry('brand.safetensors', { label: 'brand' })];
    const pc = await mountReady(studio);
    await openLoraMenu(pc.wrapper);
    await until(() => {
      expect(menuRows().map((row) => row.textContent)).toContain(w().common.openFolder);
    });
    cleanUp();

    setHost('192.168.1.7');
    const phone = await mountReady(studio);
    await openLoraMenu(phone.wrapper);
    await until(() => {
      expect(menuRows().map((row) => row.textContent)).toContain('brand');
    });
    expect(menuRows().map((row) => row.textContent)).not.toContain(w().common.openFolder);
  });
});

describe('«Правити» on a phone', () => {
  it('shows the parameters tab, so the base lands where the user sees it and the prompt takes focus', async () => {
    narrowWindow();
    const { wrapper, store } = await mountReady(holdFrames(fakeParamsStudio(), [A, B, C, D]));
    const shell = useShellStore();
    shell.tab = 'gallery';
    store.emit({ kind: 'edit', id: A });
    await until(() => {
      expect(refLabels(wrapper)).toEqual([w().web.features.compose.chip.base]);
    });
    expect(shell.tab).toBe('params');
    await until(() => {
      expect(document.activeElement).toBe(promptField(wrapper));
    });
  });
});

describe('«Правити» and a drop on «База» are one act', () => {
  const styled = () => {
    const studio = holdFrames(fakeParamsStudio(), [A, B, C, D]);
    studio.frames.set(A, frameFixture(A, { style: 'watercolour' }));
    return studio;
  };

  it('«Правити»: the toast, the focus and the frame’s style, and «Скасувати» takes all but the focus back', async () => {
    const { wrapper, store } = await mountReady(styled());
    const draft = useDraftStore();
    store.emit({ kind: 'edit', id: A });
    await until(() => {
      expect(draft.style).toBe('watercolour');
    });
    expect(toastTexts().at(-1)).toBe(
      w().web.features.compose.frameTo(w().web.features.compose.chip.base),
    );
    await until(() => {
      expect(document.activeElement).toBe(promptField(wrapper));
    });
    undoLastToast();
    await flushPromises();
    expect(refLabels(wrapper)).toEqual([]);
    expect(draft.style).toBe('');
  });

  it('«Скасувати» before the frame is read brings no chip after it', async () => {
    const studio = styled();
    const { store } = await mountReady(studio);
    const draft = useDraftStore();
    const read = studio.client.frames.get;
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.spyOn(studio.client.frames, 'get').mockImplementationOnce((...args) =>
      gate.then(() => read(...args)),
    );
    store.emit({ kind: 'edit', id: A });
    await until(() => {
      expect(toastTexts().at(-1)).toBe(
        w().web.features.compose.frameTo(w().web.features.compose.chip.base),
      );
    });
    undoLastToast();
    await flushPromises();
    release();
    await flushPromises();
    expect(draft.refs).toEqual([]);
    expect(draft.style).toBe('');
  });

  it('a frame dropped on «База»: the same toast, focus and style', async () => {
    const { wrapper } = await mountReady(styled());
    const draft = useDraftStore();
    const carry = carryIds([A]);
    await until(() => {
      expect(wrapper.find('[data-testid="drop-side-base"]').exists()).toBe(true);
    });
    carry.over(wrapper.get('[data-testid="drop-side-base"]').element);
    carry.release();
    await until(() => {
      expect(draft.style).toBe('watercolour');
    });
    expect(toastTexts().at(-1)).toBe(
      w().web.features.compose.frameTo(w().web.features.compose.chip.base),
    );
    await nextTick();
    expect(document.activeElement).toBe(promptField(wrapper));
  });

  it('a frame that already is the base only says so', async () => {
    const { wrapper, store } = await mountReady(styled());
    store.emit({ kind: 'edit', id: A });
    await until(() => {
      expect(refLabels(wrapper)).toEqual([w().web.features.compose.chip.base]);
    });
    store.emit({ kind: 'edit', id: A });
    await until(() => {
      expect(toastTexts().at(-1)).toBe(w().common.alreadyBase);
    });
  });
});

describe('removing the applied base and undoing it', () => {
  it('keeps the next generation a card of its own, as before the removal', async () => {
    const { wrapper } = await mountReady(holdFrames(fakeParamsStudio(), [A, B, C, D]));
    const draft = useDraftStore();
    draft.addRefs([{ kind: 'frame', id: A, name: 'Кадр', thumb: '' }]);
    draft.assign({ base: true, baseApplied: true });
    await nextTick();
    await badgeOf(wrapper, 0)?.trigger('click');
    await until(() => {
      expect(draft.refs).toHaveLength(0);
    });
    undoLastToast();
    await until(() => {
      expect(draft.refs).toHaveLength(1);
    });
    expect([draft.base, draft.baseApplied]).toEqual([true, true]);
  });
});

describe('«Встановити … і згенерувати»', () => {
  it('sends nothing more while the files come in: a second press waits', async () => {
    const studio = studioWithMissingFile();
    const download = vi
      .spyOn(studio.client.models, 'download')
      .mockReturnValue(new Promise(() => undefined));
    const { wrapper } = await mountReady(studio);
    await typePrompt(wrapper, 'лисиця');
    pressGenerate();
    await until(() => {
      expect(
        toastTexts().some((text) =>
          text.startsWith(w().web.shared.lib.engineWords.modelFilesMissing),
        ),
      ).toBe(true);
    });
    expect(studio.client.generate.submit).toHaveBeenCalledTimes(1);
    document.body.querySelector<HTMLElement>('.c-toast__undo')?.click();
    await until(() => {
      expect(download).toHaveBeenCalledTimes(1);
    });
    pressGenerate();
    await flushPromises();
    expect(studio.client.generate.submit).toHaveBeenCalledTimes(1);
  });
});
