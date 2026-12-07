import { createMemoryHistory } from 'vue-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { fakeProject, makeFakeStudio } from '../testing/fake-studio.ts';
import { fakeAccess, lockClient } from '../testing/locked-studio.ts';
import { createStudioApp } from './create-studio-app.ts';

import type { DoorState, FakeAccess } from '../testing/locked-studio.ts';
import { until } from '../testing/until.ts';

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    cleanup();
  }
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, '__onart');
  document.documentElement.removeAttribute('data-onart-ready');
});

/** The SPA at `path` on a studio that holds this device at the door while `door.locked`. */
function mountLocked(path: string, door: DoorState, access: FakeAccess) {
  const studio = makeFakeStudio();
  studio.projects = [fakeProject('sandbox', 'Sandbox')];
  const history = createMemoryHistory();
  history.push(path);
  const built = createStudioApp({
    client: lockClient(studio.client, door),
    history,
    retryDelay: () => 5,
    access,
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
  const router = built.app.config.globalProperties.$router;
  return { root, built, studio, router };
}

const field = (root: HTMLElement) =>
  root.querySelector<HTMLInputElement>('[data-testid="guard-password"] input');
const submit = (root: HTMLElement) =>
  root.querySelector<HTMLButtonElement>('[data-testid="guard-submit"]');

/** Types into the password field the way a person does. */
async function type(root: HTMLElement, text: string): Promise<void> {
  const input = field(root);
  if (input === null) {
    throw new Error('no password field');
  }
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await until(() => {
    expect(input.value).toBe(text);
  });
}

const press = (root: HTMLElement) => {
  submit(root)?.click();
};

const guardShown = (root: HTMLElement) =>
  until(() => {
    expect(field(root)).not.toBeNull();
  });

describe('the guard page', () => {
  it('a device the studio holds is sent to the guard, remembering where it was heading', async () => {
    const door = { locked: true };
    const { root, built } = mountLocked('/p/prj_0000000007?frame=frm_1', door, fakeAccess(door));
    await guardShown(root);

    expect(built.app.config.globalProperties.$route.name).toBe('guard');
    expect(built.app.config.globalProperties.$route.query.to).toBe('/p/prj_0000000007?frame=frm_1');
  });
  it('sends a wrong password to the studio once, and stays on the guard', async () => {
    const door = { locked: true };
    const access = fakeAccess(door);
    const { root } = mountLocked('/', door, access);
    await guardShown(root);

    await type(root, 'not-it');
    press(root);
    await until(() => {
      expect(access.tries).toEqual(['not-it']);
    });
    expect(field(root)).not.toBeNull();
  });
  it('lets a right password in, back to where the person was heading', async () => {
    const door = { locked: true };
    const access = fakeAccess(door);
    const { root, built } = mountLocked('/trash', door, access);
    await guardShown(root);

    await type(root, 'hunter22');
    press(root);
    await until(() => {
      expect(built.app.config.globalProperties.$route.path).toBe('/trash');
    });
    expect(access.tries).toEqual(['hunter22']);
  });
  it('a press during the wait after many tries sends nothing, and the first press after it goes through', async () => {
    const door = { locked: true };
    const access = fakeAccess(door);
    access.script.push({ ok: false, reason: 'wait', retryAfterSec: 3 });
    const { root } = mountLocked('/', door, access);
    await guardShown(root);

    await type(root, 'again');
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    press(root);
    await until(() => {
      expect(access.tries).toHaveLength(1);
    });
    // a press during the wait sends nothing
    press(root);
    expect(access.tries).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(3000);
    await type(root, 'third');
    press(root);
    await until(() => {
      expect(access.tries).toEqual(['again', 'third']);
    });
  });
  it('never shows on a device the studio does not hold: it passes straight on', async () => {
    const door = { locked: false };
    const access = fakeAccess(door);
    const { root, built } = mountLocked('/guard?to=%2Ftrash', door, access);
    await until(() => {
      expect(built.app.config.globalProperties.$route.path).toBe('/trash');
    });
    expect(field(root)).toBeNull();
    expect(access.statusCalls).toBe(1);
  });

  it('does not follow a `to` that leaves the app', async () => {
    const door = { locked: false };
    const { built } = mountLocked('/guard?to=%2F%2Fevil.example', door, fakeAccess(door));
    await until(() => {
      expect(built.app.config.globalProperties.$route.name).not.toBe('guard');
    });
    expect(built.app.config.globalProperties.$route.fullPath).not.toContain('evil');
  });
});

describe('a refusal on the way', () => {
  it('sends a device that is signed out in the middle of its work to the guard, and back after the password', async () => {
    const door = { locked: false };
    const access = fakeAccess(door);
    const { root, built, studio } = mountLocked('/', door, access);
    await until(() => {
      expect(root.querySelector('.c-top-bar')).not.toBeNull();
    });
    await until(() => {
      expect(built.app.config.globalProperties.$route.path).toBe(
        `/p/${studio.projects[0]?.id ?? ''}`,
      );
    });
    const here = built.app.config.globalProperties.$route.fullPath;

    // the password was changed: the next call is refused
    door.locked = true;
    void built.queryClient.invalidateQueries();
    await guardShown(root);
    expect(built.app.config.globalProperties.$route.name).toBe('guard');
    expect(built.app.config.globalProperties.$route.query.to).toBe(here);

    await type(root, 'hunter22');
    press(root);
    await until(() => {
      expect(built.app.config.globalProperties.$route.fullPath).toBe(here);
    });
  });

  it('sends a device to the guard when the event stream is refused', async () => {
    const door = { locked: true };
    const { root, built } = mountLocked('/trash', door, fakeAccess(door));
    await guardShown(root);
    expect(built.app.config.globalProperties.$route.query.to).toBe('/trash');
  });
});
