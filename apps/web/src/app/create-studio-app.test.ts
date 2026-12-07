import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { createMemoryHistory } from 'vue-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { useDraftStore } from '../features/compose/index.ts';
import { fakeProject, makeFakeStudio } from '../testing/fake-studio.ts';
import { createStudioApp } from './create-studio-app.ts';

import type { DraftSeam } from '../features/compose/index.ts';
import type { FakeStudio } from '../testing/fake-studio.ts';
import { until } from '../testing/until.ts';

const cleanups: (() => void)[] = [];
/**
 * The `/kit` showcase loads sample pictures with `fetch`: unstubbed, happy-dom asks whatever listens on its localhost:3000
 * and a reset of that socket prints `socket hang up` into the run. The stub stays for the whole file (a picture asked for
 * after the test ends must not reach the real fetch); the file's environment ends with it.
 */
const fetchStub = vi.fn(() => Promise.resolve(new Response(null, { status: 404 })));
beforeAll(() => {
  vi.stubGlobal('fetch', fetchStub);
});
beforeEach(() => {
  fetchStub.mockClear();
});
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    cleanup();
  }
  Reflect.deleteProperty(globalThis, '__ONART_AGENT__');
  Reflect.deleteProperty(window, '__onart');
  document.documentElement.removeAttribute('data-onart-ready');
});

/** Mounts the whole SPA on `studio` and starts its event stream, as `main.ts` does. */
const mountStudio = (studio: FakeStudio, path = '/'): HTMLElement => mountBuilt(studio, path).root;

/** The same, handing back what `createStudioApp` built (`draft`: where the parameters panel's draft is kept). */
const mountBuilt = (
  studio: FakeStudio,
  path = '/',
  draft?: DraftSeam,
): { root: HTMLElement; built: ReturnType<typeof createStudioApp> } => {
  const history = createMemoryHistory();
  history.push(path);
  const built = createStudioApp({
    client: studio.client,
    history,
    retryDelay: () => 5,
    ...(draft === undefined ? {} : { draft }),
  });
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
  return { root, built };
};

const text = (root: HTMLElement, id: string): string | undefined =>
  root.querySelector(`[data-testid="${id}"]`)?.textContent.trim();

const AT = '2026-10-17T10:00:00.000Z';

describe('the SPA shell', () => {
  it('gives the parameters panel the draft the studio keeps for the workspace the page shows', async () => {
    const asked: string[] = [];
    const seam: DraftSeam = {
      read: (workspaceId) => {
        asked.push(workspaceId);
        return Promise.resolve({ prompt: 'a prompt the studio kept' });
      },
      write: () => Promise.resolve(),
    };
    const { built } = mountBuilt(makeFakeStudio(), '/', seam);
    const draft = useDraftStore(built.app.config.globalProperties.$pinia);

    await until(() => {
      expect(draft.prompt).toBe('a prompt the studio kept');
    });
    expect(asked).toEqual([MAIN_WORKSPACE_ID]);
    expect(draft.waiting).toBe(false);
  });

  it('asks the studio for the projects again when one is added on the server', async () => {
    const studio = makeFakeStudio();
    mountStudio(studio);
    await until(() => {
      expect(studio.calls.projectsList).toBeGreaterThan(0);
      expect(studio.eventCalls).toHaveLength(1);
    });

    const added = fakeProject('poster', 'Poster');
    studio.projects.push(added);
    studio.emit({ id: 1, type: 'project.created', at: AT, data: added });

    await until(() => {
      expect(studio.calls.projectsList).toBe(2);
    });
  });

  it('patches the status from engine and queue events without asking the server again', async () => {
    const studio = makeFakeStudio();
    const root = mountStudio(studio);
    await until(() => {
      expect(root.querySelector('[data-testid="queue-trigger"]')).not.toBeNull();
      expect(text(root, 'queue-count')).toBeUndefined();
      expect(studio.eventCalls).toHaveLength(1);
    });

    studio.emit({
      id: 1,
      type: 'engine.status',
      at: AT,
      data: { kind: 'stub', state: 'failed', model: null, message: 'boom' },
    });
    studio.emit({
      id: 2,
      type: 'queue.status',
      at: AT,
      data: {
        paused: false,
        running: 'job_0000000001',
        queued: 2,
        waitingGpu: 0,
        waitingModel: 0,
        llm: [],
        // every job enters a spell
        spell: { startedAt: AT, total: 3, done: 0, failed: 0, cancelled: 0 },
        turns: [],
      },
    });

    await until(() => {
      // the one running and the two waiting
      expect(text(root, 'queue-count')).toBe('3');
    });
    expect(studio.calls.systemStatus).toBe(1);
  });

  it('resumes after a drop from the last event id and refetches the projects it may have missed', async () => {
    const studio = makeFakeStudio();
    mountStudio(studio);
    await until(() => {
      expect(studio.eventCalls).toHaveLength(1);
    });
    studio.emit({ id: 41, type: 'job.updated', at: AT, data: {} });
    studio.emit({ id: 42, type: 'job.updated', at: AT, data: {} });
    await until(() => {
      // the list, and the opened project looked at again (`recheck`)
      expect(studio.calls.projectsList).toBe(2);
    });

    studio.projects.push(fakeProject('missed'));
    studio.drop();

    await until(() => {
      expect(studio.eventCalls).toEqual([undefined, '42']);
      expect(studio.calls.projectsList).toBe(3);
    });
  });
});

describe('the agent API’s hooks', () => {
  it('is ready once the first route is mounted and system.status has settled, in every build', async () => {
    const { built } = mountBuilt(makeFakeStudio());

    await expect(built.ready).resolves.toBeUndefined();
  });

  it('is ready also when the studio does not answer, and ready never rejects', async () => {
    const studio = makeFakeStudio();
    studio.client.system.status = () => Promise.reject(new Error('studio down'));
    const { built } = mountBuilt(studio);

    await expect(built.ready).resolves.toBeUndefined();
  });

  it('exposes the live router, query client, Pinia and ready as window.__onart when the define asks', async () => {
    vi.stubGlobal('__ONART_AGENT__', true);
    const { built } = mountBuilt(makeFakeStudio());

    const handle = Reflect.get(window, '__onart') as {
      router: { push(path: string): Promise<unknown>; currentRoute: { value: { path: string } } };
      queryClient: unknown;
      pinia: unknown;
      ready: Promise<void>;
    };
    expect(Object.keys(handle).sort()).toEqual(['pinia', 'queryClient', 'ready', 'router']);
    expect(handle.queryClient).toBe(built.queryClient);
    expect(handle.pinia).toBeTruthy();
    await handle.ready;

    // the router is the app's own: pushing a route moves the page
    await handle.router.push('/kit');
    await until(() => {
      expect(handle.router.currentRoute.value.path).toBe('/kit');
      expect(fetch).toHaveBeenCalled();
    });
  });
});
