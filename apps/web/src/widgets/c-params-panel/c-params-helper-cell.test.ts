import { afterEach, describe, expect, it } from 'vitest';

import { useDraftStore } from '../../features/compose/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { GEMMA_ID, QWEN_ID } from '../../testing/llm-catalog.ts';
import { fakeParamsLlmStudio } from '../../testing/params-llm-studio.ts';
import {
  cellOf,
  cleanUp,
  menuRows,
  mountPanel,
  mountReady,
  pickRow,
  ready,
  toastTexts,
  undoLastToast,
} from './test-harness.ts';
import { until } from '../../testing/until.ts';

afterEach(cleanUp);

describe('the «Асистент» cell', () => {
  it('shows the helper, makes another model the helper with a toast, and «Скасувати» puts the first back', async () => {
    const studio = fakeParamsLlmStudio();
    const { wrapper } = await mountReady(studio);
    await until(() => {
      expect(cellOf(wrapper, w().common.assistant).text()).toContain('Qwen3.5-4B');
    });

    await cellOf(wrapper, 'Асистент').trigger('click');
    await pickRow('Gemma 4 E4B');
    await until(() => {
      expect(studio.llm.sets).toEqual([{ source: 'studio', local: { active: GEMMA_ID } }]);
    });
    expect(toastTexts()).toContain(w().web.entities.llm.helperChoice.picked('Gemma 4 E4B'));

    undoLastToast();
    await until(() => {
      expect(studio.llm.sets.at(-1)).toEqual({ source: 'studio', local: { active: QWEN_ID } });
    });
  });

  it('writes the source with the switch: on sends the helper to the server, off gives it back to the studio’s model', async () => {
    const studio = fakeParamsLlmStudio();
    const { wrapper, queryClient } = await mountReady(studio);
    await until(() => {
      expect(cellOf(wrapper, w().common.assistant).text()).toContain('Qwen3.5-4B');
    });
    await cellOf(wrapper, 'Асистент').trigger('click');
    await pickRow('Інший сервер');
    await until(() => {
      expect(studio.llm.sets).toEqual([{ source: 'external' }]);
    });
    // the panel mounts no event stream: the settings are read again, as `settings.changed` would make it
    await queryClient.invalidateQueries();
    expect(toastTexts()).toContain(w().web.entities.llm.helperChoice.external);
    // the menu stays open and its list is now the server's: the models the check returned, no «Знайти LLM»
    await until(() => {
      expect(menuRows().map((row) => row.querySelector('.c-menu__label')?.textContent)).toEqual([
        w().web.shared.ui.menu.otherServer,
        'qwen3.5-9b',
        'gemma-3-12b',
      ]);
    });
    expect(menuRows()[0]?.getAttribute('aria-checked')).toBe('true');
    await pickRow('Інший сервер');
    await until(() => {
      expect(studio.llm.sets.at(-1)).toEqual({ source: 'studio' });
    });
    await queryClient.invalidateQueries();
    await until(() => {
      expect(cellOf(wrapper, w().common.assistant).text()).toContain('Qwen3.5-4B');
    });
  });

  it('puts the assistant on another connected server from the menu: one llm.active write, the server in use is the one pressed, with a toast', async () => {
    const studio = fakeParamsLlmStudio();
    const server = (id: string, host: string) => ({
      id,
      address: `http://${host}/v1`,
      host,
      keySet: false,
    });
    studio.llm.settings = {
      ...studio.llm.settings,
      llm: {
        ...studio.llm.settings.llm,
        source: 'external',
        servers: [server('llm-1', 'first.lan:8080'), server('llm-2', 'second.lan:8080')],
        active: 'llm-1',
      },
    };
    const { wrapper, queryClient } = await mountReady(studio);
    await cellOf(wrapper, 'Асистент').trigger('click');
    await until(() => {
      expect(menuRows().map((row) => row.querySelector('.c-menu__label')?.textContent)).toContain(
        'second.lan:8080',
      );
    });
    await pickRow('second.lan:8080');
    await until(() => {
      expect(studio.llm.sets).toEqual([{ active: 'llm-2' }]);
    });
    expect(studio.llm.settings.llm.active).toBe('llm-2');
    expect(toastTexts()).toContain(w().web.entities.llm.helperChoice.picked('second.lan:8080'));
    // the panel mounts no event stream: the settings are read again, as `settings.changed` would make it
    await queryClient.invalidateQueries();
    expect(studio.llm.settings.llm.baseUrl).toBe('http://second.lan:8080/v1');
    // the menu stays open on both servers after the settings are read again
    expect(menuRows().map((row) => row.querySelector('.c-menu__label')?.textContent)).toEqual(
      expect.arrayContaining(['first.lan:8080', 'second.lan:8080']),
    );
  });

  it('picks the server’s model with the switch on, and writes only llm.model', async () => {
    const studio = fakeParamsLlmStudio();
    studio.llm.settings = {
      ...studio.llm.settings,
      llm: { ...studio.llm.settings.llm, source: 'external' },
    };
    const { wrapper } = await mountReady(studio);
    await cellOf(wrapper, 'Асистент').trigger('click');
    await until(() => {
      expect(menuRows().length).toBeGreaterThan(1);
    });
    await pickRow('gemma-3-12b');
    await until(() => {
      expect(studio.llm.sets).toEqual([{ model: 'gemma-3-12b' }]);
    });
  });

  it('puts an action row in the list’s place while the other server is down, and it opens «Хмарні моделі»', async () => {
    const studio = fakeParamsLlmStudio();
    studio.llm.settings = {
      ...studio.llm.settings,
      llm: { ...studio.llm.settings.llm, source: 'external' },
    };
    studio.llm.test = { ok: false, error: 'connection refused' };
    const { wrapper, router } = mountPanel(studio, { settings: true });
    await ready(wrapper);
    await cellOf(wrapper, 'Асистент').trigger('click');
    await pickRow('Підключити сервер');
    await until(() => {
      expect(router.currentRoute.value.query.settings).toBe('cloud');
    });
    expect(studio.llm.sets).toEqual([]);
  });

  it('makes «Згенерувати» with only a «Задум» the same door while there is no assistant: no call, no frame', async () => {
    const studio = fakeParamsLlmStudio();
    studio.llm.settings = {
      ...studio.llm.settings,
      // a server was chosen with its model, and it does not answer
      llm: { ...studio.llm.settings.llm, source: 'external', model: 'llama-3' },
    };
    studio.llm.test = { ok: false, error: 'connection refused' };
    const { wrapper } = await mountReady(studio);
    await until(() => {
      // ✦ says why it cannot work, by its tooltip and name, not by a line in the cell
      expect(wrapper.get('[data-testid="idea-write"]').attributes('aria-label')).toBe(
        `${w().common.assistant}: ${w().web.entities.llm.checkLine.noConnection.toLowerCase()}`,
      );
    });
    useDraftStore().idea = 'кіт на даху';
    await wrapper.get('[data-testid="generate"]').trigger('click');
    await until(() => {
      expect(toastTexts()).toContain(w().web.entities.llm.checkLine.noConnection);
    });
    expect(studio.corrected).toEqual([]);
    expect(studio.submitted).toEqual([]);
  });

  it('on another device than this PC shows the name and opens no menu', async () => {
    const studio = fakeParamsLlmStudio();
    const host = window as unknown as { happyDOM: { setURL: (url: string) => void } };
    host.happyDOM.setURL('http://192.168.1.20:9240/');
    try {
      const { wrapper } = await mountReady(studio);
      await until(() => {
        expect(cellOf(wrapper, w().common.assistant).text()).toContain('Qwen3.5-4B');
      });
      await cellOf(wrapper, 'Асистент').trigger('click');
      expect(document.body.querySelector('.c-menu__item')).toBeNull();
      expect(studio.llm.sets).toEqual([]);
    } finally {
      host.happyDOM.setURL('http://localhost:3000/');
    }
  });
});
