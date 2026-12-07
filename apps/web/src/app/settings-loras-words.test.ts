import { describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import { w } from '../shared/i18n/index.ts';
import { localRepo } from '../testing/loras-local.ts';
import { fakeLorasStudio, hubDetail, hubRepo, mib } from '../testing/loras-studio.ts';
import { loraEntry } from '../testing/params-studio.ts';
import { until } from '../testing/until.ts';
import { click } from './gallery-harness.ts';
import {
  detailOf,
  detailReady,
  enterOn,
  localPageReady,
  needIn,
  openLoras,
  pressKey,
  rowOf,
  rowsDrawn,
  type,
  useLorasHarness,
  wordsField,
} from './loras-harness.ts';
import { find, onPage, setHost } from './settings-harness.ts';

import type { LorasStudio } from '../testing/loras-studio.ts';

useLorasHarness();

const PENCIL = 'acme/pencil-sketch';
const FROM_HF = 'hf\\acme\\pencil-sketch\\lora.safetensors';
const BY_HAND = 'styles/ink.safetensors';
const BY_HAND_ROW = 'local/styles_ink.safetensors';

/** A hub repo whose one file is here (words from its card), and a file the user dropped in that the hub does not know (words from the file). */
function studioWith(): LorasStudio {
  const repo = hubRepo(PENCIL, {
    installed: true,
    files: [
      {
        path: 'lora.safetensors',
        bytes: mib(295),
        sha256: 'b'.repeat(64),
        compatibility: 'compatible',
        state: { state: 'present', name: FROM_HF },
      },
    ],
  });
  const studio = fakeLorasStudio([
    repo,
    localRepo(BY_HAND, { triggerWords: ['inkwash', 'sumi'] }, 'ink'),
  ]);
  studio.details[PENCIL] = hubDetail(repo);
  studio.catalog = [
    loraEntry(FROM_HF, {
      label: 'pencil-sketch',
      sizeBytes: mib(295),
      triggerWords: ['pencil sketch'],
      triggerSource: 'card',
      origin: {
        repo: PENCIL,
        revision: 'a'.repeat(40),
        path: 'lora.safetensors',
        url: `https://huggingface.co/${PENCIL}`,
      },
    }),
    loraEntry(BY_HAND, {
      label: 'ink',
      sizeBytes: mib(120),
      triggerWords: ['inkwash', 'sumi'],
      triggerSource: 'file',
    }),
  ];
  studio.derived[FROM_HF] = { words: ['pencil sketch'], source: 'card' };
  return studio;
}

/** «Налаштувати» of the open page: the words fields are on its sub-page. */
async function openSettings(): Promise<void> {
  click(onPage('[data-testid="lora-configure"]'));
  await until(() => {
    expect(find('[data-testid="lora-words-fields"]')).not.toBeNull();
  });
}

/** The page of the file the user dropped in, open on its words field. */
async function openByHand(studio: LorasStudio, settings = true) {
  const m = await openLoras(studio);
  await rowsDrawn(2);
  click(rowOf(BY_HAND_ROW));
  await localPageReady();
  if (settings) {
    await openSettings();
    // the page has drawn the catalog's answer (the file's words) before anyone types into the field: a late answer redraws it, and a focus typed into goes with it
    await until(() => {
      expect(wordsField(BY_HAND).value).toBe('inkwash, sumi');
    });
  }
  return m;
}

/** Where the words of `name` came from, as its field says it. */
const source = (name: string): string =>
  onPage(
    `[data-testid="lora-words-${name.replaceAll('\\', '\\\\')}"] [data-testid="lora-words-source"]`,
  ).textContent.trim();

describe('the «LoRA» page: editing trigger words', () => {
  it('saves on Enter, once, with the words split at commas, and reads the catalog again', async () => {
    const studio = studioWith();
    await openByHand(studio);
    const field = wordsField(BY_HAND);
    await type(field, ' inkwash ,  sumi e,,  brush ');
    enterOn(field);
    await until(() => {
      expect(studio.wordSets).toEqual([
        { name: BY_HAND, triggerWords: ['inkwash', 'sumi e', 'brush'] },
      ]);
    });
    // the words are the user's own now
    await until(() => {
      expect(source(BY_HAND)).toBe(w().web.entities.lora.wordsSource.user);
    });
    expect(wordsField(BY_HAND).value).toBe('inkwash, sumi e, brush');
  });

  it('saves on leaving the field, and makes no call when nothing changed', async () => {
    const studio = studioWith();
    await openByHand(studio);
    const field = wordsField(BY_HAND);
    // the same words, spaced differently
    await type(field, 'inkwash,sumi');
    field.blur();
    await until(() => {
      expect(field.value).toBe('inkwash, sumi');
    });
    expect(studio.wordSets).toEqual([]);
    await type(field, 'inkwash, sumi, ink');
    field.blur();
    await until(() => {
      expect(studio.wordSets).toHaveLength(1);
    });
  });

  it('saves nothing when the window loses focus (Alt+Tab) with half the words typed', async () => {
    const studio = studioWith();
    await openByHand(studio);
    const field = wordsField(BY_HAND);
    await type(field, 'inkwash, sumi, ha');
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    // the blur's handler runs inside the call; a tick lets any save it started reach the studio
    field.blur();
    await nextTick();
    hasFocus.mockRestore();
    expect(studio.wordSets).toEqual([]);
    expect(field.value).toBe('inkwash, sumi, ha');
  });

  it('takes Esc on an unsent edit back first, then leaves the page, then closes the window', async () => {
    const studio = studioWith();
    const m = await openByHand(studio);
    const field = wordsField(BY_HAND);
    await type(field, 'something else');
    const event = pressKey('Escape');
    expect(event.defaultPrevented).toBe(true);
    await until(() => {
      expect(field.value).toBe('inkwash, sumi');
    });
    expect(detailOf()).toBe(BY_HAND_ROW);
    expect(studio.wordSets).toEqual([]);
    // nothing to take back: Esc leaves the sub-page, then goes back to the list, the modal stays
    pressKey('Escape');
    await until(() => {
      expect(find('[data-testid="lora-words-fields"]')).toBeNull();
    });
    expect(detailOf()).toBe(BY_HAND_ROW);
    pressKey('Escape');
    await until(() => {
      expect(detailOf()).toBe('');
    });
    expect(m.router.currentRoute.value.query.settings).toBe('local-models');
    pressKey('Escape');
    await until(() => {
      expect(find('[data-settings-modal]')).toBeNull();
    });
    expect(studio.wordSets).toEqual([]);
  });

  it('edits the words of a hub LoRA on its page, forgets the user’s own when the field is emptied, and the derived ones return with their source', async () => {
    const studio = studioWith();
    const first = studio.catalog[0];
    if (first !== undefined) {
      first.triggerWords = ['mine'];
      first.triggerSource = 'user';
    }
    await openLoras(studio);
    await rowsDrawn(2);
    click(needIn(PENCIL, 'lora-name'));
    await detailReady();
    await until(() => {
      expect(find('[data-testid="lora-configure"]')).not.toBeNull();
    });
    expect(find('[data-testid="lora-words-fields"]')).toBeNull();
    await openSettings();
    await until(() => {
      expect(source(FROM_HF)).toBe(w().web.entities.lora.wordsSource.user);
    });
    // the field stands with the words the catalog gave before anyone types into it
    await until(() => {
      expect(wordsField(FROM_HF).value).toBe('mine');
    });
    const field = wordsField(FROM_HF);
    await type(field, '');
    enterOn(field);
    await until(() => {
      expect(studio.wordSets).toEqual([{ name: FROM_HF, triggerWords: [] }]);
    });
    await until(() => {
      expect(source(FROM_HF)).toBe(w().web.entities.lora.wordsSource.card);
    });
    expect(wordsField(FROM_HF).value).toBe('pencil sketch');
  });

  it('sends nothing for an emptied field whose words are not the user’s', async () => {
    const studio = studioWith();
    await openByHand(studio);
    const field = wordsField(BY_HAND);
    await type(field, '');
    enterOn(field);
    await until(() => {
      expect(wordsField(BY_HAND).value).toBe('inkwash, sumi');
    });
    expect(studio.wordSets).toEqual([]);
  });
});

describe('the page of a file the hub does not know, and another device', () => {
  it('lets another device edit the words, and gives it no folder', async () => {
    setHost('http://192.168.1.20:9240/app/');
    const studio = studioWith();
    await openByHand(studio);
    expect(find('[data-testid="lora-folder"]')).toBeNull();
    const field = wordsField(BY_HAND);
    await type(field, 'phone words');
    enterOn(field);
    await until(() => {
      expect(studio.wordSets).toEqual([{ name: BY_HAND, triggerWords: ['phone words'] }]);
    });
  });
});
