import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { graftDeletes } from '../testing/delete-studio.ts';
import { localRepo } from '../testing/loras-local.ts';
import { fakeLorasStudio, hubRepo, mib } from '../testing/loras-studio.ts';
import { loraEntry } from '../testing/params-studio.ts';
import { until } from '../testing/until.ts';
import { toastButton, toasts } from './environment-harness.ts';
import { click } from './gallery-harness.ts';
import { openLoras, rowOf, rowsDrawn, useLorasHarness } from './loras-harness.ts';
import { onPage } from './settings-harness.ts';

useLorasHarness();

/** A right click on `el`. */
const rightClick = (el: Element): void => {
  el.dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 50 }),
  );
};
/** The labels of the open menu's rows. */
const menuRows = (): string[] =>
  [...document.body.querySelectorAll('.c-menu__item')].map((item) => item.textContent.trim());

const PENCIL = 'acme/pencil-sketch';
const FROM_HF = 'hf\\acme\\pencil-sketch\\lora.safetensors';
const BY_HAND = 'styles/ink.safetensors';

/** A repo with a file the studio downloaded (its to delete) and a file the user dropped in (never touched); `fetched` false makes the repo's file a hand-placed one the hub lists by its hash. */
function studioWithDeletes(fetched = true) {
  const studio = fakeLorasStudio([
    hubRepo(PENCIL, {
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
    }),
    localRepo(BY_HAND, {}, 'ink'),
  ]);
  studio.catalog = [
    loraEntry(FROM_HF, {
      sizeBytes: mib(295),
      ...(fetched
        ? {
            origin: {
              repo: PENCIL,
              revision: 'a'.repeat(40),
              path: 'lora.safetensors',
              url: `https://huggingface.co/${PENCIL}`,
            },
          }
        : {}),
    }),
    loraEntry(BY_HAND, { sizeBytes: mib(120) }),
  ];
  const log = graftDeletes(studio.gallery.studio, 'loras', {
    deleted: () => {
      // the list is read again by the delete's own refresh; the fake keeps its rows
    },
    undone: () => {
      // the same
    },
  });
  return { studio, log };
}

describe('«Видалити» in the context menu of a LoRA card', () => {
  it('deletes the files of a repo from Hugging Face at once and names the profiles that kept their name; «Скасувати» sends the hold back', async () => {
    const { studio, log } = studioWithDeletes();
    log.answer = { profiles: ['Сад', 'Місто'] };
    await openLoras(studio);
    await rowsDrawn(2);
    rightClick(rowOf(PENCIL));
    await until(() => {
      expect(menuRows()).toEqual([w().common.delete]);
    });
    click(onPage('[data-menu-row]'));
    await until(() => {
      expect(log.deletes).toEqual([{ name: FROM_HF }]);
    });
    expect(toasts()).toContain(
      w().web.features.modelDelete.deletedFromProfiles(
        w().web.features.modelDelete.loraDeleted,
        2,
      ) + w().common.undo,
    );
    click(toastButton(w().web.features.modelDelete.loraDeleted));
    await until(() => {
      expect(log.undone).toEqual(['hold_0000000000000001']);
    });
  });

  it('offers «Видалити» on a repo whose file was placed by hand too, and on a file of his own the hub does not know', async () => {
    const { studio, log } = studioWithDeletes(false);
    await openLoras(studio);
    await rowsDrawn(2);
    rightClick(rowOf(PENCIL));
    await until(() => {
      expect(menuRows()).toEqual([w().common.delete]);
    });
    click(onPage('[data-menu-row]'));
    await until(() => {
      expect(log.deletes).toEqual([{ name: FROM_HF }]);
    });
    rightClick(rowOf('local/styles_ink.safetensors'));
    await until(() => {
      expect(menuRows()).toEqual([w().common.delete]);
    });
    click(onPage('[data-menu-row]'));
    await until(() => {
      expect(log.deletes).toEqual([{ name: FROM_HF }, { name: BY_HAND }]);
    });
  });
});
