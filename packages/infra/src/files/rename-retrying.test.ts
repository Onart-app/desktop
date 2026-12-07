import { describe, expect, it } from 'vitest';

import { renameRetryingSync, retryingBusy } from './rename-retrying.ts';

const failing = (code: string, times: number) => {
  let calls = 0;
  const act = (): Promise<void> => {
    calls += 1;
    return calls <= times
      ? Promise.reject(Object.assign(new Error(code), { code }))
      : Promise.resolve();
  };
  return { act, calls: () => calls };
};

const noPause = (): Promise<void> => Promise.resolve();

describe('renameRetryingSync', () => {
  it('tries again after a busy rename, and throws any other error at once', () => {
    let tries = 0;
    const rename = (): void => {
      tries += 1;
      const code = tries === 3 ? 'ENOENT' : 'EBUSY';
      throw Object.assign(new Error(code), { code });
    };

    expect(() => {
      renameRetryingSync('a', 'b', { rename, pause: () => undefined });
    }).toThrow('ENOENT');
    expect(tries).toBe(3);
  });
});

describe('retryingBusy', () => {
  it('tries again after EBUSY and EPERM until the act goes through', async () => {
    const busy = failing('EBUSY', 2);
    const held = failing('EPERM', 1);

    await retryingBusy(busy.act, noPause);
    await retryingBusy(held.act, noPause);

    expect(busy.calls()).toBe(3);
    expect(held.calls()).toBe(2);
  });

  it('throws any other error at once, and a busy one that outlasts the attempts', async () => {
    const other = failing('EACCES', 1);
    const stuck = failing('EBUSY', 99);

    await expect(retryingBusy(other.act, noPause)).rejects.toMatchObject({ code: 'EACCES' });
    await expect(retryingBusy(stuck.act, noPause)).rejects.toMatchObject({ code: 'EBUSY' });

    expect(other.calls()).toBe(1);
    expect(stuck.calls()).toBe(5);
  });
});
