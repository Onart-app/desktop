import { afterEach, describe, expect, it } from 'vitest';

import { useFrameStore } from '../../entities/frame/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { clearToasts } from '../../shared/ui/index.ts';
import { fakeCollection } from '../../testing/fake-collections.ts';
import { A, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { until } from '../../testing/until.ts';
import { mounted } from './test-dom.ts';
import { mountPreview } from './test-harness.ts';

afterEach(() => {
  for (const wrapper of mounted.splice(0)) {
    wrapper.unmount();
  }
  clearToasts();
});

const ROW = 'Відкрити в колекції';
const rows = (): HTMLElement[] => [
  ...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]'),
];
const rowNamed = (text: string): HTMLElement | undefined =>
  rows().find((row) => row.textContent.includes(text));

/** Opens the viewer on A and its menu; `inside`: from the view of a collection (frames of several projects), else from a project. */
async function openMenu(inside: boolean) {
  const studio = fakePreviewStudio();
  const made = fakeCollection('Люди');
  studio.studio.collections.push(made);
  const view = mountPreview(studio.client, A, PREVIEW_IDS, { collection: inside ? made.id : null });
  mounted.push(view.wrapper);
  await until(() => {
    expect(view.wrapper.find('[data-testid="preview-prompt"]').exists()).toBe(true);
  });
  await view.wrapper.find('[data-testid="preview-image"]').trigger('contextmenu');
  return { studio, view };
}

describe('the viewer of a frame from elsewhere', () => {
  it('names the frame’s project in its head and offers «Відкрити в колекції», which asks the page to open it', async () => {
    const { studio, view } = await openMenu(true);
    const project = studio.studio.projects[0];
    await until(() => {
      expect(view.wrapper.find('[data-testid="preview-project"]').text()).toBe(
        w().web.entities.project.line(project?.name ?? ''),
      );
    });
    expect(rowNamed(ROW)).toBeDefined();
    const heard: unknown[] = [];
    useFrameStore().onIntent((intent) => heard.push(intent));

    rowNamed(ROW)?.click();

    await until(() => {
      expect(heard).toEqual([{ kind: 'open-in-project', card: A, projectId: project?.id }]);
    });
  });

  it('says nothing of the project and has no such row in a project’s own view', async () => {
    const { view } = await openMenu(false);
    expect(rowNamed(ROW)).toBeUndefined();
    expect(view.wrapper.find('[data-testid="preview-project"]').exists()).toBe(false);
  });
});
