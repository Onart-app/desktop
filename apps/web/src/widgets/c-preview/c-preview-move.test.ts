import { afterEach, describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { clearToasts } from '../../shared/ui/index.ts';
import { fakeProject } from '../../testing/fake-studio.ts';
import { A, B, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { until } from '../../testing/until.ts';
import { mounted } from './test-dom.ts';
import { mountPreview } from './test-harness.ts';

afterEach(() => {
  for (const wrapper of mounted.splice(0)) {
    wrapper.unmount();
  }
  clearToasts();
  for (const leftover of document.body.querySelectorAll('[role="alertdialog"]')) {
    leftover.remove();
  }
});

const PICKED = 'Постер';
const menuRows = (): HTMLElement[] => [
  ...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]'),
];

describe('the viewer of a frame in a workspace', () => {
  it('«Перемістити…» of its menu opens the picker, a pick moves the frame at once and steps to the next', async () => {
    const studio = fakePreviewStudio();
    studio.studio.projects.push(fakeProject('poster', 'Постер'));
    const asked: unknown[] = [];
    (studio.client.frames as unknown as Record<string, unknown>).move = (input: unknown) => {
      asked.push(input);
      return Promise.resolve({ items: [] });
    };
    const view = mountPreview(studio.client, A, PREVIEW_IDS);
    mounted.push(view.wrapper);
    await until(() => {
      expect(view.wrapper.find('[data-testid="preview-prompt"]').exists()).toBe(true);
    });

    await view.wrapper.find('[data-testid="preview-image"]').trigger('contextmenu');
    [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')]
      .find((row) => row.textContent.includes('Перемістити…'))
      ?.click();
    // the picker lists the workspace's projects and ends with the way to the dialog
    await until(() => {
      expect(
        menuRows().some((row) =>
          row.textContent.includes(w().web.features.frameActions.moveElsewhere),
        ),
      ).toBe(true);
    });
    menuRows()
      .find((row) => row.textContent.includes(PICKED))
      ?.click();

    await until(() => {
      expect(asked).toHaveLength(1);
      expect(view.wrapper.emitted('open')).toEqual([[B]]);
    });
  });
});
