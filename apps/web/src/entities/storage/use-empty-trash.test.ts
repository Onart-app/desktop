import { afterEach, describe, expect, it, vi } from 'vitest';

import { clearToasts } from '../../shared/ui/index.ts';
import { makeFakeStudio } from '../../testing/fake-studio.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { until } from '../../testing/until.ts';
import { useEmptyTrash } from './use-empty-trash.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { MountedHooks } from '../../testing/hook-app.ts';

const opened: MountedHooks<unknown>[] = [];
afterEach(() => {
  for (const one of opened.splice(0)) {
    one.unmount();
  }
  clearToasts();
});

/** The fake studio's client with `storage.emptyTrash` answered by `emptyTrash`. */
function withTrash(emptyTrash: () => Promise<unknown>): StudioClient {
  const base = makeFakeStudio().client as unknown as { storage: Record<string, unknown> };
  return { ...base, storage: { ...base.storage, emptyTrash } } as unknown as StudioClient;
}

describe('«Кошик» of the disk section', () => {
  it('asks first, then calls storage.emptyTrash once', async () => {
    const emptyTrash = vi.fn(() => Promise.resolve({ purged: 3, left: 0 }));
    const mounted = mountHooks(withTrash(emptyTrash), () => useEmptyTrash());
    opened.push(mounted);

    const emptied = mounted.api.empty(140_000_000);
    await until(() => {
      expect(mounted.api.ask.open.value).toBe(true);
    });
    expect(emptyTrash).not.toHaveBeenCalled();
    mounted.api.ask.confirm();

    expect(await emptied).toBe(true);
    expect(emptyTrash).toHaveBeenCalledTimes(1);
  });

  it('a «Скасувати» empties nothing', async () => {
    const emptyTrash = vi.fn();
    const mounted = mountHooks(withTrash(emptyTrash), () => useEmptyTrash());
    opened.push(mounted);

    const emptied = mounted.api.empty(1);
    await until(() => {
      expect(mounted.api.ask.open.value).toBe(true);
    });
    mounted.api.ask.setOpen(false);

    expect(await emptied).toBe(false);
    expect(emptyTrash).not.toHaveBeenCalled();
  });
});
