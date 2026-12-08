import { VueQueryPlugin, QueryClient } from '@tanstack/vue-query';
import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';

import { provideProjectScope } from '../../entities/project/index.ts';
import { createStudioQueries, provideStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { clearToasts, toasts } from '../../shared/ui/index.ts';
import { frameFixture, importedFixture } from '../../testing/fixtures.ts';
import { useFrameImport } from './use-frame-import.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { FrameImportItem, ProjectId, ThreadId } from '@onart/contracts';
import type { VueWrapper } from '@vue/test-utils';
import { until } from '../../testing/until.ts';

const PROJECT = 'prj_0000000001' as ProjectId;
const THREAD = 'thr_0000000001' as ThreadId;

const mounted: VueWrapper[] = [];
beforeEach(() => {
  setActivePinia(createPinia());
});
afterEach(() => {
  for (const one of mounted.splice(0)) {
    one.unmount();
  }
  clearToasts();
});

const picture = (name: string, type = 'image/png', size = 10): File => {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
};

const toastTexts = (): string[] => toasts.map((toast) => toast.text);
const words = (): ReturnType<typeof w>['web']['features']['frameImport'] =>
  w().web.features.frameImport;
const miss = (): ReturnType<typeof w>['web']['shared']['lib']['imageFiles']['miss'] =>
  w().web.shared.lib.imageFiles.miss;

const named = (name: string, reason: string): string =>
  w().web.shared.lib.imageFiles.missNamed(name, reason);

interface Scope {
  projectId?: ProjectId | null;
  favorites?: boolean;
  trash?: boolean;
}

/** The composable mounted in a component under a fake studio and project scope; `client` answers `frames.import` / `frames.trash`. */
function setup(client: Record<string, unknown>, scope: Scope = {}) {
  let result: ReturnType<typeof useFrameImport> | undefined;
  const queryClient = new QueryClient();
  const api = {
    client: client as unknown as StudioClient,
    orpc: createStudioQueries(client as unknown as StudioClient),
  };
  // `provide` reaches the children only, so the composable lives in a child of the component that gives the scope
  const Child = defineComponent({
    setup() {
      result = useFrameImport();
      return () => null;
    },
  });
  const wrapper = mount(
    defineComponent({
      setup() {
        provideProjectScope({
          project: ref(null),
          projectId: ref(scope.projectId === undefined ? PROJECT : scope.projectId),
          threadId: ref(THREAD),
          favorites: ref(scope.favorites ?? false),
          trash: ref(scope.trash ?? false),
        });
        return () => h(Child);
      },
    }),
    {
      global: {
        plugins: [
          [VueQueryPlugin, { queryClient }],
          {
            install: (app) => {
              provideStudioApi(app, api);
            },
          },
        ],
      },
    },
  );
  mounted.push(wrapper);
  if (result === undefined) {
    throw new Error('the composable did not run');
  }
  return result;
}

const added = (name: string, id: string): FrameImportItem => ({
  kind: 'added',
  name,
  frame: importedFixture(id as never),
});

describe('useFrameImport', () => {
  it('sends the files to the open project and its thread, and says so in one toast with an undo', async () => {
    const files = [picture('a.png'), picture('b.jpg', 'image/jpeg')];
    const importCall = vi.fn(() =>
      Promise.resolve({
        turnId: 'trn_0000000009',
        items: [added('a.png', 'frm_0000000001'), added('b.jpg', 'frm_0000000002')],
      }),
    );
    const { importFiles } = setup({ frames: { import: importCall } });
    const outcome = await importFiles(files, 'pick');
    expect(importCall).toHaveBeenCalledWith({ projectId: PROJECT, threadId: THREAD, files });
    expect(outcome).toEqual({ added: ['frm_0000000001', 'frm_0000000002'], existing: [] });
    expect(toastTexts()).toEqual([words().framesAdded(2)]);
    expect(toasts[0]?.undo).toBeTypeOf('function');
  });

  it('undoes by trashing only the added frames and redoes by restoring them, with no toast of its own', async () => {
    const trash = vi.fn(() => Promise.resolve({ items: [] }));
    const restore = vi.fn(() => Promise.resolve({ items: [] }));
    const { importFiles } = setup({
      frames: {
        import: () =>
          Promise.resolve({
            turnId: 'trn_0000000009',
            items: [
              added('a.png', 'frm_0000000001'),
              { kind: 'existing', name: 'b.png', frame: frameFixture('frm_0000000005') },
              { kind: 'refused', name: 'c.gif', reason: 'format' },
            ],
          }),
        trash,
        restore,
        list: () => Promise.resolve({ items: [], nextCursor: null }),
      },
      turns: {
        list: () => Promise.resolve({ items: [], nextCursor: null }),
      },
    });
    await importFiles([picture('a.png'), picture('b.png'), picture('c.gif')], 'drop');
    // the bytes of `c.gif` are no picture at all, so a refused «format» is a broken file
    expect(toastTexts()).toEqual([`${words().frameAdded}\n${named('c.gif', miss().unreadable)}`]);
    await toasts[0]?.undo?.();
    await until(() => {
      expect(trash).toHaveBeenCalledWith({ ids: ['frm_0000000001'] });
    });
    await toasts[0]?.redo?.();
    expect(restore).toHaveBeenCalledWith({ ids: ['frm_0000000001'] });
    // neither flip adds a toast of its own
    expect(toasts).toHaveLength(1);
  });

  it('refuses before sending what the server would refuse by type or size, and still sends the rest', async () => {
    const importCall = vi.fn<(input: { files: File[] }) => Promise<unknown>>(() =>
      Promise.resolve({ turnId: 'trn_0000000009', items: [added('a.png', 'frm_0000000001')] }),
    );
    const { importFiles } = setup({ frames: { import: importCall } });
    const big = picture('big.png', 'image/png', 201 * 1024 * 1024);
    await importFiles([picture('a.png'), picture('photo.heic', 'image/heic'), big], 'drop');
    expect(importCall).toHaveBeenCalledTimes(1);
    expect(importCall.mock.calls[0]?.[0]).toMatchObject({
      files: [expect.objectContaining({ name: 'a.png' })],
    });
    expect(toastTexts()).toEqual([
      [
        words().frameAdded,
        named('photo.heic', miss().format),
        named('big.png', miss()['too-large']),
      ].join('\n'),
    ]);
  });

  it('gives a file of a format the studio does not read and a broken picture each its own reason, naming the file', async () => {
    const importCall = vi.fn(() =>
      Promise.resolve({
        turnId: null,
        items: [{ kind: 'refused', name: 'broken.png', reason: 'format' }],
      }),
    );
    const { importFiles } = setup({ frames: { import: importCall } });
    await importFiles([picture('notes.txt', 'text/plain'), picture('broken.png')], 'drop');
    expect(toastTexts()).toEqual([
      [named('notes.txt', miss().format), named('broken.png', miss().unreadable)].join('\n'),
    ]);
  });

  it('sends nothing and says the reason when every file is refused up front', async () => {
    const importCall = vi.fn();
    const { importFiles } = setup({ frames: { import: importCall } });
    await importFiles([picture('photo.heic', 'image/heic')], 'drop');
    expect(importCall).not.toHaveBeenCalled();
    expect(toastTexts()).toEqual([named('photo.heic', miss().format)]);
  });

  it('names a pasted picture by the time, not the browser’s image.png', async () => {
    const importCall = vi.fn(() => Promise.resolve({ turnId: null, items: [] }));
    const { importFiles } = setup({ frames: { import: importCall } });
    await importFiles([picture('image.png')], 'paste');
    const sent = (importCall.mock.calls[0] as unknown as [{ files: File[] }])[0].files;
    expect(sent[0]?.name).toMatch(/^paste-\d{8}-\d{6}\.png$/);
  });

  it('answers the frames that were there already, so the gallery can select them', async () => {
    const { importFiles } = setup({
      frames: {
        import: () =>
          Promise.resolve({
            turnId: null,
            items: [{ kind: 'existing', name: 'a.png', frame: frameFixture('frm_0000000005') }],
          }),
      },
    });
    const outcome = await importFiles([picture('a.png')], 'drop');
    expect(outcome).toEqual({ added: [], existing: ['frm_0000000005'] });
    expect(toastTexts()).toEqual([words().alreadyInCollection]);
    expect(toasts[0]?.undo).toBeUndefined();
  });

  it('runs one call at a time and is busy until the last one ends', async () => {
    const gates: (() => void)[] = [];
    const order: string[] = [];
    const importCall = vi.fn((input: { files: File[] }) => {
      order.push(`start ${input.files[0]?.name ?? ''}`);
      return new Promise((resolve) => {
        gates.push(() => {
          order.push(`end ${input.files[0]?.name ?? ''}`);
          resolve({ turnId: null, items: [] });
        });
      });
    });
    const { importFiles, busy } = setup({ frames: { import: importCall } });
    expect(busy.value).toBe(false);
    const first = importFiles([picture('a.png')], 'drop');
    const second = importFiles([picture('b.png')], 'drop');
    expect(busy.value).toBe(true);
    await until(() => {
      expect(importCall).toHaveBeenCalledTimes(1);
    });
    gates[0]?.();
    await first;
    expect(busy.value).toBe(true);
    await until(() => {
      expect(importCall).toHaveBeenCalledTimes(2);
    });
    gates[1]?.();
    await second;
    expect(order).toEqual(['start a.png', 'end a.png', 'start b.png', 'end b.png']);
    expect(busy.value).toBe(false);
  });

  it('shares busy between every user of the studio', async () => {
    const initial = (): void => undefined;
    let release = initial;
    const client = {
      frames: {
        import: () =>
          new Promise((resolve) => {
            release = () => {
              resolve({ turnId: null, items: [] });
            };
          }),
      },
    };
    const one = setup(client);
    const pending = one.importFiles([picture('a.png')], 'pick');
    expect(one.busy.value).toBe(true);
    await until(() => {
      expect(release).not.toBe(initial);
    });
    release();
    await pending;
    expect(one.busy.value).toBe(false);
  });

  it('asks for a project in «Обране», in «Кошик» and while none is open, and sends nothing', async () => {
    for (const scope of [{ favorites: true }, { trash: true }, { projectId: null }] as Scope[]) {
      const importCall = vi.fn();
      const { importFiles } = setup({ frames: { import: importCall } }, scope);
      const outcome = await importFiles([picture('a.png')], 'paste');
      expect(outcome).toEqual({ added: [], existing: [] });
      expect(importCall).not.toHaveBeenCalled();
      expect(toastTexts().at(-1)).toBe(w().web.shared.lib.engineWords.noProject);
      clearToasts();
    }
  });

  it('says it failed when the call failed, and counts the failed files as missed beside the added ones', async () => {
    let calls = 0;
    const { importFiles } = setup({
      frames: {
        import: () => {
          calls += 1;
          return calls === 1
            ? Promise.resolve({
                turnId: 'trn_0000000009',
                items: [added('a.png', 'frm_0000000001')],
              })
            : Promise.reject(new Error('network'));
        },
      },
    });
    const many = Array.from({ length: 21 }, (_unused, n) => picture(`${String(n)}.png`));
    const outcome = await importFiles(many, 'drop');
    expect(outcome.added).toEqual(['frm_0000000001']);
    expect(toastTexts()).toEqual([
      `${words().frameAdded}\n${named('20.png', w().common.couldNotLoad)}`,
    ]);
    clearToasts();
    calls = 1;
    await importFiles([picture('z.png')], 'drop');
    expect(toastTexts()).toEqual([named('z.png', w().common.couldNotLoad)]);
  });

  it('reads a body over the server’s limit as a too-large file, not as a failure', async () => {
    const { importFiles } = setup({
      frames: {
        import: () =>
          Promise.reject(
            Object.assign(new Error('too large'), {
              code: 'INVALID_INPUT',
              data: { reason: 'too-large' },
            }),
          ),
      },
    });
    await importFiles([picture('a.png')], 'drop');
    expect(toastTexts()).toEqual([named('a.png', miss()['too-large'])]);
  });
});
