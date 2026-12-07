import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { stubInfo } from '../../testing/fake-models.ts';
import { modelInfoFixture } from '../../testing/fixtures.ts';
import { stubView } from '../../testing/stub-view.ts';
import { A, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import CPreviewPhone from './c-preview-phone/index.vue';
import { barLabels, openedFrom, openPhone, setupPhone } from './phone-dom.ts';
import { button } from './test-dom.ts';
import { until } from '../../testing/until.ts';

import type { MenuEntry } from '../../shared/ui/index.ts';

setupPhone(stubView);

// the phone is a device on the network: the folder is on the PC, so «Показати в теці» is not offered
const open = () => {
  openedFrom('192.168.1.20');
  // a second installed model keeps «Той самий кадр на іншій моделі» on
  return openPhone(fakePreviewStudio({ models: [modelInfoFixture(), stubInfo()] }), A, PREVIEW_IDS);
};

/** The rows of the open «⋯» menu, by label. */
const menuRows = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
];
const rowLabels = (): string[] => menuRows().map((row) => row.textContent.trim());

const openMore = async (view: Awaited<ReturnType<typeof open>>): Promise<void> => {
  await button(view.wrapper, 'Ще').trigger('click');
  await until(() => {
    expect(menuRows().length).toBeGreaterThan(0);
  });
};

describe('the phone bar «⋯»', () => {
  it('holds every row of the viewer’s menu that has no button («Правити» among them), in the menu’s order, with no folder row', async () => {
    const view = await open();
    await openMore(view);
    const entries = view.wrapper.findComponent(CPreviewPhone).props('entries') as MenuEntry[];
    const buttons = barLabels(view);
    const rest = entries.flatMap((entry) =>
      typeof entry !== 'string' && 'label' in entry && !buttons.includes(entry.label)
        ? [entry.label]
        : [],
    );
    expect(rowLabels()).toEqual(rest);
    expect(rowLabels()).toContain(w().web.features.frameActions.rows.edit);
    expect(
      entries.some(
        (entry) => typeof entry !== 'string' && 'value' in entry && entry.value === 'reveal',
      ),
    ).toBe(false);
  });

  it('runs a row of «⋯» as the same action as the viewer menu: «Вирізати фон» queues the cutout', async () => {
    const view = await open();
    await openMore(view);
    // the helper acts stand in the folder «Обробити»
    menuRows()
      .find((row) => row.textContent.includes(w().web.features.frameActions.rows.process))
      ?.click();
    await until(() => {
      expect(
        menuRows().some((row) =>
          row.textContent.includes(w().web.features.frameActions.rows.cutout),
        ),
      ).toBe(true);
    });
    menuRows()
      .find((row) => row.textContent.includes('Вирізати фон'))
      ?.click();
    await until(() => {
      expect(view.calls.run).toHaveBeenCalledWith({ frameId: A, kind: 'cutout' });
    });
  });
});
