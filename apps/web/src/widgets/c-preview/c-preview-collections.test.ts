import { afterEach, describe, expect, it } from 'vitest';

import { useCollectionStore } from '../../entities/collection/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { clearToasts, toasts } from '../../shared/ui/index.ts';
import { fakeCollection } from '../../testing/fake-collections.ts';
import { A, B, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { until } from '../../testing/until.ts';
import { mounted } from './test-dom.ts';
import { mountPreview } from './test-harness.ts';

afterEach(() => {
  for (const wrapper of mounted.splice(0)) {
    wrapper.unmount();
  }
  clearToasts();
});

const rows = (): HTMLElement[] => [
  ...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]'),
];
const rowNamed = (text: string): HTMLElement | undefined =>
  rows().find((row) => row.textContent.includes(text));
/** The name the menu's «new collection» row carries and the studio is asked to make. */
const newName = (): string => w().web.entities.collection.newName;

/** Opens the viewer on A and its right-click menu; `inside`: from the view of the collection «Люди». */
async function openMenu(inside = false) {
  const studio = fakePreviewStudio();
  const made = fakeCollection('Люди');
  studio.studio.collections.push(made);
  const view = mountPreview(studio.client, A, PREVIEW_IDS, {
    collection: inside ? made.id : null,
  });
  mounted.push(view.wrapper);
  await until(() => {
    expect(view.wrapper.find('[data-testid="preview-prompt"]').exists()).toBe(true);
  });
  await view.wrapper.find('[data-testid="preview-image"]').trigger('contextmenu');
  return { studio, made, view };
}

describe("the viewer's door to collections", () => {
  it("«До добірки…» lists the workspace's collections and puts the open frame in the picked one", async () => {
    const { studio, made } = await openMenu();
    expect(rowNamed(w().web.features.frameActions.rows.uncollect)).toBeUndefined();
    rowNamed(w().web.features.frameActions.rows.collect)?.click();
    await until(() => {
      expect(rowNamed(newName())).toBeDefined();
    });
    rowNamed('Люди')?.click();

    await until(() => {
      expect(studio.studio.collectionCalls.put).toEqual([{ id: made.id, frameIds: [A] }]);
    });
  });

  it('«Нова добірка» makes the collection and puts the frame in, but opens no name box in the foot', async () => {
    const { studio } = await openMenu();
    rowNamed(w().web.features.frameActions.rows.collect)?.click();
    await until(() => {
      expect(rowNamed(newName())).toBeDefined();
    });
    rowNamed(newName())?.click();

    await until(() => {
      expect(studio.studio.collectionCalls.put).toHaveLength(1);
    });
    expect(studio.studio.collectionCalls.added.map((call) => call.name)).toEqual([newName()]);
    expect(useCollectionStore().renaming).toBeNull();
    expect(JSON.stringify(toasts)).toContain(`«${newName()}»`);
  });

  it("«Прибрати з добірки» is in a collection's own view and takes the open frame out", async () => {
    const { studio, made } = await openMenu(true);
    studio.studio.collectionMembers[made.id] = [A, B];
    expect(rowNamed(w().web.features.frameActions.rows.uncollect)).toBeDefined();
    rowNamed(w().web.features.frameActions.rows.uncollect)?.click();

    await until(() => {
      expect(studio.studio.collectionCalls.take).toEqual([{ id: made.id, frameIds: [A] }]);
    });
  });
});
