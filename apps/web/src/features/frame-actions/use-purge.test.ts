import { describe, expect, it, vi } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { usePurgeConfirm } from './use-purge.ts';

import type { FrameId, WorkspaceId } from '@onart/contracts';

/** The question the words table asks before frames (and the versions that go with them) are deleted for good. */
const question = (count: number, more = false, versions = 0): string =>
  w().web.features.frameActions.purgeQuestion(
    w().web.features.frameActions.rows.purge,
    count,
    more,
    versions,
  );

const WS: WorkspaceId = 'wsp_aaaaaaaaaa';
const ids = (n: number): FrameId[] =>
  Array.from({ length: n }, (_unused, i) => `frm_000000000${String(i)}` as FrameId);

describe('usePurgeConfirm', () => {
  it('asks about frames with the right plural, and purges them once on confirm', async () => {
    const purge = vi.fn(() => Promise.resolve());
    const { open, title, ask, confirm } = usePurgeConfirm(purge);

    for (const n of [1, 2, 5, 21]) {
      ask(ids(n));
      expect(open.value).toBe(true);
      expect(title.value).toBe(question(n));
    }

    ask(ids(2));
    open.value = false; // the dialog closes itself before it says «confirm»
    await confirm();
    await confirm();
    expect(purge).toHaveBeenCalledTimes(1);
    expect(purge).toHaveBeenCalledWith({ ids: ids(2) });
  });

  it('asks about the whole trash by the ids it counted, so a frame trashed meanwhile stays', async () => {
    const purge = vi.fn(() => Promise.resolve());
    const { title, askAll, confirm } = usePurgeConfirm(purge);

    askAll(WS, ids(3), false);
    expect(title.value).toBe(question(3));
    await confirm();
    expect(purge).toHaveBeenCalledWith({ ids: ids(3) }, { leaveRefused: true });
  });

  it('says «N+» and asks the server for all when the trash is bigger than the counted page', async () => {
    const purge = vi.fn(() => Promise.resolve());
    const { title, askAll, confirm } = usePurgeConfirm(purge);

    askAll(WS, ids(5), true);
    expect(title.value).toBe(question(5, true));
    await confirm();
    expect(purge).toHaveBeenCalledWith({ all: true, workspaceId: WS });
  });

  it('asks nothing about nothing', () => {
    const { open, ask, askAll } = usePurgeConfirm(() => Promise.resolve());
    ask([]);
    askAll(WS, [], false);
    expect(open.value).toBe(false);
  });
});

describe('usePurgeConfirm, a trashed card’s other versions', () => {
  it('says them in the question, as the trash’s toast does, also for the whole trash', () => {
    const { title, ask, askAll } = usePurgeConfirm(() => Promise.resolve());
    ask(ids(1), 2);
    expect(title.value).toBe(question(1, false, 2));
    ask(ids(3), 5);
    expect(title.value).toBe(question(3, false, 5));
    askAll(WS, ids(2), true, 1);
    expect(title.value).toBe(question(2, true, 1));
  });
});

describe('usePurgeConfirm, live frames (Shift)', () => {
  it('asks once, and the call carries active so the studio trashes them first', async () => {
    const purge = vi.fn(() => Promise.resolve());
    const { title, ask, confirm } = usePurgeConfirm(purge);

    ask(ids(2), 3, { active: true });
    expect(title.value).toBe(question(2, false, 3));
    expect(purge).not.toHaveBeenCalled();
    await confirm();
    expect(purge).toHaveBeenCalledWith({ ids: ids(2), active: true });
  });

  it('deletes one version of a live card alone', async () => {
    const purge = vi.fn(() => Promise.resolve());
    const { ask, confirm } = usePurgeConfirm(purge);

    ask(ids(1), 0, { active: true, versionOnly: true });
    await confirm();
    expect(purge).toHaveBeenCalledWith({ ids: ids(1), versionOnly: true, active: true });
  });

  it('does not carry active into the next question about the trash', async () => {
    const purge = vi.fn(() => Promise.resolve());
    const { ask, confirm } = usePurgeConfirm(purge);

    ask(ids(1), 0, { active: true });
    ask(ids(1));
    await confirm();
    expect(purge).toHaveBeenCalledWith({ ids: ids(1) });
  });
});
