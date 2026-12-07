import { describe, expect, it } from 'vitest';

import type { Filters } from '@onart/contracts';

import { w } from '../shared/i18n/index.ts';
import { fakeLorasStudio, hubDetail, hubRepo } from '../testing/loras-studio.ts';
import { noCivitaiForModel } from '../entities/lora/index.ts';
import { KEY_WORDS, PROVIDER_WORDS } from '../shared/lib/index.ts';
import { QWEN } from '../testing/fake-models.ts';
import { click } from './gallery-harness.ts';
import {
  detailReady,
  inRow,
  needIn,
  textAt,
  openLoras,
  rowsDrawn,
  useLorasHarness,
  wordOf,
} from './loras-harness.ts';
import { toastButton, toastWith, toasts } from './environment-harness.ts';
import { find, onPage, openApp, settingsReady } from './settings-harness.ts';
import { pastSettle } from '../testing/settle.ts';
import { until } from '../testing/until.ts';

useLorasHarness();

const PENCIL = 'acme/pencil-sketch';
const FILE = 'lora.safetensors';

function studioWith() {
  const studio = fakeLorasStudio([hubRepo(PENCIL), hubRepo('zed/ink-wash', { downloads: 5 })]);
  for (const item of studio.hub.items) {
    studio.details[item.repo] = hubDetail(item);
  }
  return studio;
}

/** Presses the row's download icon and waits until the row says it is queued. */
async function startOne(studio: ReturnType<typeof studioWith>): Promise<void> {
  click(needIn(PENCIL, 'lora-download'));
  await until(() => {
    expect(studio.downloads).toHaveLength(1);
    expect(wordOf(PENCIL)).toBe(w().web.entities.modelFiles.state.queued);
  });
}

describe('the «LoRA» section: stopping and failing', () => {
  it('stops a download, offers «Скасувати», and queues the same file again from it', async () => {
    const studio = studioWith();
    await openLoras(studio);
    await rowsDrawn(2);
    await startOne(studio);
    pastSettle();
    click(needIn(PENCIL, 'lora-cancel'));
    await until(() => {
      expect(toastWith(w().web.entities.downloads.stopped)).toBeDefined();
    });
    expect(studio.cancels).toEqual([{ repo: PENCIL, path: FILE }]);
    // the file is missing again: the download icon returns in the same slot
    await until(() => {
      expect(inRow(PENCIL, 'lora-download')).not.toBeNull();
    });
    expect(wordOf(PENCIL)).toBe('');
    click(toastButton('Завантаження зупинено'));
    await until(() => {
      expect(studio.downloads).toHaveLength(2);
    });
    expect(studio.downloads[1]).toEqual({ model: QWEN, repo: PENCIL, path: FILE });
    await until(() => {
      expect(wordOf(PENCIL)).toBe(w().web.entities.modelFiles.state.queued);
    });
  });
});

describe('the «LoRA» section: when the user is elsewhere', () => {
  it('toasts «LoRA завантажено» when the file arrives off the section, and not on it', async () => {
    const studio = studioWith();
    await openLoras(studio);
    await rowsDrawn(2);
    await startOne(studio);
    studio.finish(PENCIL, FILE);
    await until(() => {
      expect(inRow(PENCIL, 'lora-installed')).not.toBeNull();
    });
    expect(toasts().join('')).not.toContain(w().web.app.loraDownloaded);

    const away = studioWith();
    document.body.replaceChildren();
    await openApp('/settings/llm', away);
    await settingsReady();
    away.send(PENCIL, FILE, 'queued');
    away.finish(PENCIL, FILE);
    await until(() => {
      expect(toastWith(w().web.app.loraDownloaded)).toBeDefined();
    });
    // it did not read the hub: that section is not on screen
    expect(away.calls.hubList).toBe(0);
  });
});

const INK = 'civitai/7001';

/** A studio whose one LoRA is Civitai's; `locked` is the list's answer after Civitai refused a download made with no key stored, `key` whether a Civitai key is stored. */
function civitaiStudio(locked: boolean, key = false) {
  const studio = fakeLorasStudio([
    hubRepo(INK, {
      provider: 'civitai',
      author: 'brushwork',
      ...(locked ? { needsKey: 'civitai', keyLocked: true } : {}),
    }),
  ]);
  for (const item of studio.hub.items) {
    studio.details[item.repo] = hubDetail(item);
  }
  studio.settings = {
    ...studio.settings,
    sourceKeys: { huggingfaceSet: false, civitaiSet: key },
  };
  return studio;
}

describe('the «LoRA» section: a Civitai LoRA', () => {
  it('is tried with no key stored: its download is not locked, and its page says it may not download, with the link to make a key and the button that adds one', async () => {
    const studio = civitaiStudio(false);
    await openLoras(studio);
    await rowsDrawn(1);
    click(needIn(INK, 'lora-download'));
    await until(() => {
      expect(studio.downloads).toHaveLength(1);
    });

    click(needIn(INK, 'lora-name'));
    await detailReady();
    await until(() => {
      expect(find('[data-testid="lora-key-row"]')).not.toBeNull();
    });
    expect(textAt('[data-testid="lora-key-row"]')).toContain(KEY_WORDS.civitai.need);
    expect(onPage('[data-testid="lora-key-make"]').getAttribute('href')).toBe(
      'https://civitai.com/user/account',
    );
    expect(find('[data-testid="lora-key-add"]')).not.toBeNull();
  });

  it('«Додати ключ» opens «Хмарні моделі» on the keys page, at the key it needs', async () => {
    const studio = civitaiStudio(false);
    const { router } = await openLoras(studio);
    await rowsDrawn(1);
    click(needIn(INK, 'lora-name'));
    await detailReady();
    await until(() => {
      expect(find('[data-testid="lora-key-add"]')).not.toBeNull();
    });
    click(onPage('[data-testid="lora-key-add"]'));
    await until(() => {
      expect(router.currentRoute.value.query.settings).toBe('cloud');
      expect(find('[data-testid="source-keys-page"]')).not.toBeNull();
    });
    expect(document.activeElement).toBe(onPage('[data-testid="source-key-civitai"] input'));
  });

  it('has its download locked once Civitai refused it, and the page keeps the row', async () => {
    const studio = civitaiStudio(true);
    await openLoras(studio);
    await rowsDrawn(1);
    const button = needIn(INK, 'lora-download');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    click(button);
    expect(studio.downloads).toEqual([]);

    click(needIn(INK, 'lora-name'));
    await detailReady();
    await until(() => {
      expect(find('[data-testid="lora-key-row"]')).not.toBeNull();
    });
  });

  it('says the key did not fit when Civitai refused a stored key, with no key row, and the file stays unfetched', async () => {
    const studio = civitaiStudio(false, true);
    await openLoras(studio);
    await rowsDrawn(1);
    click(needIn(INK, 'lora-download'));
    await until(() => {
      expect(studio.downloads).toHaveLength(1);
    });
    studio.fail(INK, FILE, 'denied');
    click(needIn(INK, 'lora-name'));
    await detailReady();
    await until(() => {
      expect(textAt('[data-testid="lora-refusal"]')).toBe(KEY_WORDS.civitai.refused);
    });
    expect(find('[data-testid="lora-key-row"]')).toBeNull();
    expect(inRow(INK, 'lora-installed')).toBeNull();
  });
});

describe('the «LoRA» section: Civitai picked for a model whose family has no Civitai name', () => {
  it('keeps the pick in the head and offers «Показати всі» in the empty state, which clears the source', async () => {
    localStorage.setItem('onart.lora-hub.filters', JSON.stringify({ provider: ['civitai'] }));
    const studio = fakeLorasStudio([]);
    studio.hub.sources = ['huggingface'];
    await openLoras(studio);

    await until(() => {
      expect(textAt('[data-testid="lora-empty"]')).toContain(noCivitaiForModel());
    });
    expect(onPage('[data-testid="catalog-provider"]').getAttribute('aria-label')).toContain(
      PROVIDER_WORDS.civitai,
    );
    click(onPage('[data-testid="lora-show-all"]'));
    await until(() => {
      expect((studio.hubCalls.at(-1)?.filters as Filters | undefined)?.provider).toBeUndefined();
    });
    expect(find('[data-testid="lora-show-all"]')).toBeNull();
  });
});
