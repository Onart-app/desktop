import { describe, expect, it } from 'vitest';

import { createServerPin } from './server-pin.ts';

import type { ServerBuild } from './server-pin.ts';

/** A page built as `own`, a server whose answer the test changes, and a reload counter with the page's memory of it. */
function pageWith(own: string | undefined, first: ServerBuild | undefined) {
  const server = { answer: first };
  const memory = { value: null as string | null };
  const state = { reloads: 0, storage: true };
  const pin = createServerPin({
    own,
    fetchBuild: () => Promise.resolve(server.answer),
    memory: state.storage
      ? {
          read: () => memory.value,
          write: (value) => {
            memory.value = value;
          },
        }
      : undefined,
    reload: () => {
      state.reloads += 1;
    },
  });
  return { pin, server, state };
}

describe('createServerPin', () => {
  it('reloads once when the server serves another build, however often it checks', async () => {
    const { pin, state } = pageWith('old', { pid: 7, web: 'new' });
    await pin.check();
    await pin.check();
    await pin.check();
    expect(state.reloads).toBe(1);
  });

  it('reloads again for a later server start that still differs', async () => {
    const { pin, server, state } = pageWith('old', { pid: 7, web: 'new' });
    await pin.check();
    server.answer = { pid: 8, web: 'newer' };
    await pin.check();
    expect(state.reloads).toBe(2);
  });

  it('does nothing while the builds match, or the server names none, or cannot be read', async () => {
    const { pin, server, state } = pageWith('a', { pid: 7, web: 'a' });
    await pin.check();
    server.answer = { pid: 7, web: undefined };
    await pin.check();
    server.answer = undefined;
    await pin.check();
    expect(state.reloads).toBe(0);
  });

  it('does nothing without a stamp of its own (a dev server, a test)', async () => {
    const { pin, state } = pageWith(undefined, { pid: 7, web: 'new' });
    await pin.check();
    expect(state.reloads).toBe(0);
  });
});
