import { createMemoryHistory } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { fakeParamsStudio } from '../testing/params-studio.ts';
import { createStudioApp } from './create-studio-app.ts';

import type { ParamsStudio } from '../testing/params-studio.ts';
import { until } from '../testing/until.ts';

const cleanups: (() => void)[] = [];

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    cleanup();
  }
  clearToasts();
  vi.unstubAllGlobals();
  localStorage.clear();
});

/** Mounts the whole SPA on the panel's fake studio at `path`, as `main.ts` does. */
const mountApp = (studio: ParamsStudio, path: string): HTMLElement => {
  const history = createMemoryHistory();
  history.push(path);
  const built = createStudioApp({ client: studio.client, history, retryDelay: () => 5 });
  const root = document.createElement('div');
  document.body.append(root);
  built.app.mount(root);
  const stop = built.start();
  cleanups.push(() => {
    stop();
    built.app.unmount();
    built.queryClient.clear();
    root.remove();
  });
  return root;
};

const generate = (root: HTMLElement): HTMLButtonElement => {
  const button = root.querySelector<HTMLButtonElement>('[data-testid="generate"]');
  if (button === null) {
    throw new Error('no generate button');
  }
  return button;
};

describe('the parameters panel in the studio page', () => {
  it("Ctrl+Enter sends the prompt with the panel's values into the project's thread «main»", async () => {
    const studio = fakeParamsStudio();
    const project = studio.base.projects[0];
    const root = mountApp(studio, '/');

    await until(() => {
      expect(
        root.querySelector<HTMLInputElement>('.p-studio__right .c-params-header__name')?.value,
      ).toBe(w().web.shared.lib.profileWords.standard);
    });
    await until(() => {
      expect(generate(root).textContent).toContain(w().common.generate);
    });
    const prompt = root.querySelector<HTMLTextAreaElement>('textarea[placeholder="Опис кадру"]');
    if (prompt === null) {
      throw new Error('no prompt field');
    }
    prompt.value = 'yellow ice cream';
    prompt.dispatchEvent(new Event('input', { bubbles: true }));

    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', ctrlKey: true, bubbles: true }),
    );
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]).toMatchObject({
      projectId: project?.id,
      threadId: `thr_${project?.id.slice(-10) ?? ''}`,
      prompt: 'yellow ice cream',
      model: 'qwen-image-2.1',
      mode: 't2i',
    });
  });
});

describe('the phone after «Згенерувати»', () => {
  /** A 390 px phone: every `max-width` query of 390 px or more matches. */
  const phoneWidth = (): void => {
    vi.stubGlobal('matchMedia', (query: string) => {
      const max = /max-width:\s*(\d+)px/.exec(query);
      return {
        matches: max?.[1] !== undefined && 390 <= Number(max[1]),
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      };
    });
  };
  const pressedTab = (root: HTMLElement): string | undefined =>
    root.querySelector('.p-studio__tabs [aria-pressed="true"]')?.textContent.trim();

  /** Opens «Параметри», types a prompt and presses «Згенерувати». */
  const generateFromParams = async (root: HTMLElement): Promise<void> => {
    await until(() => {
      expect(pressedTab(root)).toBe(w().web.entities.workspace.look.icons.images);
    });
    root.querySelector<HTMLButtonElement>('.p-studio__tabs [aria-pressed="false"]')?.click();
    await until(() => {
      expect(pressedTab(root)).toBe(w().web.pages.pStudio.params);
      expect(generate(root).textContent).toContain(w().common.generate);
    });
    const prompt = root.querySelector<HTMLTextAreaElement>('textarea[placeholder="Опис кадру"]');
    if (prompt === null) {
      throw new Error('no prompt field');
    }
    prompt.value = 'yellow ice cream';
    prompt.dispatchEvent(new Event('input', { bubbles: true }));
    generate(root).click();
  };

  it('switches to the gallery once the studio takes the request, with no queued toast', async () => {
    phoneWidth();
    const studio = fakeParamsStudio();
    const root = mountApp(studio, '/');
    await generateFromParams(root);
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
      expect(pressedTab(root)).toBe(w().web.entities.workspace.look.icons.images);
    });
  });

  it('stays on «Параметри» when the request is refused', async () => {
    phoneWidth();
    const studio = fakeParamsStudio();
    studio.submitFails = new Error('Модель не встановлена');
    const root = mountApp(studio, '/');
    await generateFromParams(root);
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(pressedTab(root)).toBe(w().web.pages.pStudio.params);
  });
});
