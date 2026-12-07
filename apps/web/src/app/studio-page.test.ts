import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { createMemoryHistory } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { CARRY_SLOP } from '../shared/lib/index.ts';
import { fakeProject, makeFakeStudio } from '../testing/fake-studio.ts';
import { createStudioApp } from './create-studio-app.ts';

import type { FakeStudio } from '../testing/fake-studio.ts';
import type { Router } from 'vue-router';
import { until } from '../testing/until.ts';

/** Sets the viewport width the layout's `matchMedia` queries (`max-width`) are judged by. */
const setWidth = (width: number): void => {
  vi.stubGlobal('matchMedia', (query: string) => {
    const max = /max-width:\s*(\d+)px/.exec(query);
    return {
      matches: max?.[1] !== undefined && width <= Number(max[1]),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    };
  });
};

const cleanups: (() => void)[] = [];
beforeEach(() => {
  setWidth(1440);
});
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    cleanup();
  }
  vi.unstubAllGlobals();
  localStorage.clear();
});

interface Mounted {
  root: HTMLElement;
  router: Router;
}

/** Mounts the whole SPA on `studio` at `path` and starts its event stream, as `main.ts` does. */
const mountStudio = (studio: FakeStudio, path = '/'): Mounted => {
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
  return { root, router: built.app.config.globalProperties.$router };
};

const query = (root: HTMLElement, selector: string): HTMLElement | null =>
  root.querySelector(selector);

/** The element the selector finds, or a failure that names it. */
const need = (root: HTMLElement, selector: string): HTMLElement => {
  const found = root.querySelector<HTMLElement>(selector);
  if (found === null) {
    throw new Error(`nothing matches ${selector}`);
  }
  return found;
};

const needInput = (root: HTMLElement, selector: string): HTMLInputElement => {
  const found = need(root, selector);
  if (!(found instanceof HTMLInputElement)) {
    throw new TypeError(`${selector} is not an input`);
  }
  return found;
};

const rowNames = (root: HTMLElement): string[] =>
  [...root.querySelectorAll('[data-testid="projects"] .c-nav-row .c-nav-row__name')].map((name) =>
    name.textContent.trim(),
  );

/** A studio with two projects, a few frames and one like. */
const studioWithFrames = (): { studio: FakeStudio; sandbox: string; poster: string } => {
  const studio = makeFakeStudio();
  const poster = fakeProject('poster', 'Poster');
  studio.projects.push(poster);
  const sandbox = studio.projects[0]?.id ?? '';
  studio.frames.push(
    { projectId: sandbox },
    { projectId: sandbox, vote: 'like' },
    { projectId: poster.id },
  );
  return { studio, sandbox, poster: poster.id };
};

describe('the studio page', () => {
  it('lands on the first project, and its thread «main» is ensured', async () => {
    const { studio, sandbox } = studioWithFrames();
    const { router } = mountStudio(studio);

    await until(() => {
      expect(router.currentRoute.value.fullPath).toBe(`/p/${sandbox}`);
    });
    await until(() => {
      expect(studio.ensured).toEqual([{ projectId: sandbox, slug: 'main' }]);
    });
  });

  it('opens a project by a click and keeps it in the route', async () => {
    const { studio, poster } = studioWithFrames();
    const { root, router } = mountStudio(studio);
    await until(() => {
      expect(rowNames(root)).toEqual(['Sandbox', 'Poster']);
    });

    [...root.querySelectorAll<HTMLElement>('.c-nav-row')]
      .find((row) => row.textContent.includes('Poster'))
      ?.click();

    await until(() => {
      expect(router.currentRoute.value.fullPath).toBe(`/p/${poster}`);
    });
    await until(() => {
      expect(studio.ensured).toContainEqual({ projectId: poster, slug: 'main' });
    });
  });

  it('opens «Обране» with no project and no thread', async () => {
    const { studio } = studioWithFrames();
    const { router } = mountStudio(studio, '/favorites');

    await until(() => {
      expect(router.currentRoute.value.fullPath).toBe('/favorites');
    });
    expect(studio.ensured).toEqual([]);
  });

  it('sends the old «Усе вподобане» and «Усе вибране» links to «Обране»', async () => {
    for (const old of ['/liked', '/starred']) {
      const { studio } = studioWithFrames();
      const { router } = mountStudio(studio, old);
      await until(() => {
        expect(router.currentRoute.value.fullPath).toBe('/favorites');
      });
    }
  });

  it('falls back to the first project for a link to one that is gone', async () => {
    const { studio, sandbox } = studioWithFrames();
    const { router } = mountStudio(studio, '/p/prj_9999999999');

    await until(() => {
      expect(router.currentRoute.value.fullPath).toBe(`/p/${sandbox}`);
    });
  });

  it('makes the project at once under a free name, opens it and opens its name for typing, selected', async () => {
    const { studio } = studioWithFrames();
    const { root, router } = mountStudio(studio);
    await until(() => {
      expect(rowNames(root)).toEqual(['Sandbox', 'Poster']);
    });

    query(root, '[data-testid="new-project"]')?.click();

    await until(() => {
      expect(studio.added).toEqual([
        expect.objectContaining({
          name: w().web.entities.project.newCollection,
          workspaceId: MAIN_WORKSPACE_ID,
        }),
      ]);
    });
    const added = studio.projects.find(
      (project) => project.name === w().web.entities.project.newCollection,
    );
    await until(() => {
      expect(router.currentRoute.value.fullPath).toBe(`/p/${added?.id ?? ''}`);
    });
    await until(() => {
      expect(needInput(root, '.c-nav-row .c-name-field__input').value).toBe(
        w().web.entities.project.newCollection,
      );
    });
    // the second one takes the next free name
    needInput(root, '.c-nav-row .c-name-field__input').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
    );
    query(root, '[data-testid="new-project"]')?.click();
    await until(() => {
      expect(studio.added).toHaveLength(2);
    });
    expect(studio.projects.map((project) => project.name)).toContain(
      `${w().web.entities.project.newCollection} 2`,
    );
  });

  it('names the new project in its row: Enter stores the typed name', async () => {
    const { studio } = studioWithFrames();
    const { root } = mountStudio(studio);
    await until(() => {
      expect(rowNames(root)).toEqual(['Sandbox', 'Poster']);
    });

    query(root, '[data-testid="new-project"]')?.click();
    await until(() => {
      expect(query(root, '.c-nav-row .c-name-field__input')).not.toBeNull();
    });
    const input = needInput(root, '.c-nav-row .c-name-field__input');
    input.value = 'Banner';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }),
    );

    await until(() => {
      expect(studio.renamed).toEqual([expect.objectContaining({ name: 'Banner' })]);
    });
  });

  it('says why when the studio refuses the new project, and opens no field', async () => {
    const { studio } = studioWithFrames();
    studio.refuseNext.add = { code: 'CONFLICT', reason: 'busy' };
    const { root } = mountStudio(studio);
    await until(() => {
      expect(rowNames(root)).toEqual(['Sandbox', 'Poster']);
    });

    query(root, '[data-testid="new-project"]')?.click();

    await until(() => {
      expect(document.body.textContent).toContain(w().web.shared.lib.conflictLines.busy);
    });
    expect(query(root, '.c-nav-row .c-name-field__input')).toBeNull();
  });
});

describe('the right panel’s edge dragged by the pointer', () => {
  const pointer = (type: string, x: number, init: PointerEventInit = {}): PointerEvent =>
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: 7,
      pointerType: 'mouse',
      button: 0,
      clientX: x,
      clientY: 100,
      ...init,
    });

  it('moves only past the slop, follows the pointer, and goes back to its width on Esc or a right click', async () => {
    const { root } = mountStudio(makeFakeStudio());
    await until(() => {
      expect(query(root, '.p-studio__resizer')).not.toBeNull();
    });
    const resizer = need(root, '.p-studio__resizer');
    const width = (): string | null => resizer.getAttribute('aria-valuenow');
    expect(width()).toBe('420');

    resizer.dispatchEvent(pointer('pointerdown', 800));
    window.dispatchEvent(pointer('pointermove', 800 - CARRY_SLOP + 1));
    expect(width()).toBe('420');
    window.dispatchEvent(pointer('pointermove', 750));
    await until(() => {
      expect(width()).toBe('470');
    });
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
    );
    await until(() => {
      expect(width()).toBe('420');
    });
    window.dispatchEvent(pointer('pointerup', 750));

    resizer.dispatchEvent(pointer('pointerdown', 800));
    window.dispatchEvent(pointer('pointermove', 740));
    await until(() => {
      expect(width()).toBe('480');
    });
    window.dispatchEvent(pointer('pointermove', 741, { button: 2, buttons: 3 }));
    await until(() => {
      expect(width()).toBe('420');
    });
    window.dispatchEvent(pointer('pointerup', 741));
  });
});

describe('the side panels', () => {
  it('resize the right panel from the keyboard, within limits, and reset on a double click', async () => {
    const { root } = mountStudio(makeFakeStudio());
    await until(() => {
      expect(query(root, '.p-studio__resizer')).not.toBeNull();
    });
    const resizer = need(root, '.p-studio__resizer');
    const width = (): string | null => resizer.getAttribute('aria-valuenow');
    expect(width()).toBe('420');

    resizer.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowLeft', code: 'ArrowLeft', bubbles: true }),
    );
    await until(() => {
      expect(width()).toBe('436');
    });
    for (let i = 0; i < 40; i += 1) {
      resizer.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', code: 'ArrowLeft', bubbles: true }),
      );
    }
    await until(() => {
      expect(width()).toBe('600');
    });
    resizer.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await until(() => {
      expect(width()).toBe('420');
    });
  });
});
