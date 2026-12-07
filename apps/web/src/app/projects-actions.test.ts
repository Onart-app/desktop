import { afterEach, describe, expect, it } from 'vitest';

import { click, need } from './gallery-harness.ts';
import {
  key,
  menuRow,
  menuRows,
  names,
  openProjects,
  rightClick,
  rowOf,
  toastText,
  typeInto,
  useProjectsHarness,
} from './projects-harness.ts';
import { w } from '../shared/i18n/index.ts';
import { fakeProjectsStudio } from '../testing/projects-studio.ts';
import { textMenu } from './text-menu.ts';
import { until } from '../testing/until.ts';

useProjectsHarness();

// the text menu's state is the module's: a test must not hand its open menu to the next
afterEach(() => {
  textMenu.open = false;
  textMenu.field = null;
});

const open = (path?: (bannerId: string) => string) => openProjects(fakeProjectsStudio(), path);

const fieldOf = (root: ParentNode, id: string): HTMLInputElement =>
  need(rowOf(root, id), 'input') as HTMLInputElement;

/** Opens the rename in the row of project `id` through the menu and waits for the field. */
async function renameFromMenu(root: ParentNode, id: string): Promise<HTMLInputElement> {
  rightClick(rowOf(root, id));
  await until(() => {
    expect(menuRows()).toContain(w().web.shared.ui.rename);
  });
  click(menuRow(w().web.shared.ui.rename));
  await until(() => {
    expect(rowOf(root, id).querySelector('input')).not.toBeNull();
  });
  return fieldOf(root, id);
}

describe('renaming in the row', () => {
  it('Enter stores the new name with one rename request', async () => {
    const { root, studio, banner } = await open();

    const input = await renameFromMenu(root, banner.id);

    await until(() => {
      expect(document.activeElement).toBe(input);
    });
    typeInto(input, 'Logo');
    key(input, 'Enter');

    await until(() => {
      expect(studio.renamed).toEqual([{ id: banner.id, name: 'Logo' }]);
    });
  });

  it('leaves the old name and calls nothing on Esc, and on a click away', async () => {
    const { root, studio, banner, poster } = await open();

    const first = await renameFromMenu(root, banner.id);
    typeInto(first, 'Logo');
    key(first, 'Escape');
    await until(() => {
      expect(rowOf(root, banner.id).querySelector('input')).toBeNull();
    });
    expect(names(root)[1]).toBe('Banner');

    const second = await renameFromMenu(root, poster.id);
    typeInto(second, 'Other');
    second.dispatchEvent(new FocusEvent('blur'));
    await until(() => {
      expect(rowOf(root, poster.id).querySelector('input')).toBeNull();
    });
    expect(names(root)[2]).toBe('Poster');
    expect(studio.renamed).toEqual([]);
  });

  it('starts with F2 on the row and with a double-click', async () => {
    const { root, banner, poster } = await open();

    key(rowOf(root, banner.id), 'F2');
    await until(() => {
      expect(rowOf(root, banner.id).querySelector('input')).not.toBeNull();
    });
    key(fieldOf(root, banner.id), 'Escape');
    await until(() => {
      expect(rowOf(root, banner.id).querySelector('input')).toBeNull();
    });

    rowOf(root, poster.id).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await until(() => {
      expect(rowOf(root, poster.id).querySelector('input')).not.toBeNull();
    });
  });

  it('does not send a name another project has, which the field says as it is typed, and keeps its text', async () => {
    const { root, studio, banner } = await open();
    const input = await renameFromMenu(root, banner.id);

    typeInto(input, 'poster');
    key(input, 'Enter');

    await until(() => {
      expect(input.getAttribute('aria-invalid')).toBe('true');
    });
    expect(studio.renamed).toEqual([]);
    expect(fieldOf(root, banner.id).value).toBe('poster');
  });

  it('still toasts the studio’s refusal of a name the list did not know, and keeps the field and its text', async () => {
    const { root, studio, banner } = await open();
    const input = await renameFromMenu(root, banner.id);
    studio.refuseNext.rename = { code: 'CONFLICT', reason: 'name-taken' };

    typeInto(input, 'Fresh');
    key(input, 'Enter');

    await until(() => {
      expect(toastText()).toContain(w().common.nameTaken);
    });
    expect(fieldOf(root, banner.id).value).toBe('Fresh');
    expect(document.activeElement).toBe(fieldOf(root, banner.id));
  });
});
