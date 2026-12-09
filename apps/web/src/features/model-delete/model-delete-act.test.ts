import { UNDO_WINDOW_MS } from '@onart/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { ActRefused, useActStore } from '../../shared/lib/index.ts';
import { clearToasts, toasts } from '../../shared/ui/index.ts';
import { makeFakeStudio } from '../../testing/fake-studio.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { until } from '../../testing/until.ts';
import { useModelDelete } from './use-model-delete.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { MountedHooks } from '../../testing/hook-app.ts';

const opened: MountedHooks<unknown>[] = [];
afterEach(() => {
  for (const one of opened.splice(0)) {
    one.unmount();
  }
  clearToasts();
  vi.useRealTimers();
});

/** The fake studio's client with its `models` group replaced (the queries the hook reads reject as "not faked"). */
function withModels(models: Record<string, unknown>): StudioClient {
  const base = makeFakeStudio().client as unknown as { models: Record<string, unknown> };
  return { ...base, models: { ...base.models, ...models } } as unknown as StudioClient;
}

const deleted = (holdId: string) => ({
  holdId,
  removed: [],
  kept: [],
  profiles: [],
  freedBytes: 0,
  broken: [],
});

describe('a model delete enters the history with its hold', () => {
  it('undo brings the hold back, redo deletes again and the new hold counts a new expiry', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-03T10:00:00Z'));
    let holds = 0;
    const remove = vi.fn(() => {
      holds += 1;
      return Promise.resolve(deleted(`hld_${String(holds)}`));
    });
    const undoDelete = vi.fn(() => Promise.resolve({}));
    const client = withModels({ delete: remove, undoDelete });
    const mounted = mountHooks(client, () => useModelDelete());
    opened.push(mounted);

    expect(await mounted.api.remove('model', ['flux'])).toBe(true);
    const act = useActStore();
    const row = act.rows.at(-1);
    expect(row?.expires).toBe(Date.now() + UNDO_WINDOW_MS);

    expect((await act.flipLatest('undo')).kind).toBe('done');
    expect(undoDelete).toHaveBeenCalledWith({ holdId: 'hld_1' });

    vi.advanceTimersByTime(UNDO_WINDOW_MS / 2);
    expect((await act.flipLatest('redo')).kind).toBe('done');
    expect(remove).toHaveBeenCalledTimes(2);
    expect(act.rows.at(-1)?.expires).toBe(Date.now() + UNDO_WINDOW_MS);

    expect((await act.flipLatest('undo')).kind).toBe('done');
    expect(undoDelete).toHaveBeenLastCalledWith({ holdId: 'hld_2' });
  });

  it('a file he placed by hand: the delete holds it, and the undo brings it back', async () => {
    const deleteFile = vi.fn().mockResolvedValueOnce(deleted('hld_mine'));
    const undoDelete = vi.fn(() => Promise.resolve({}));
    const mounted = mountHooks(withModels({ deleteFile, undoDelete }), () => useModelDelete());
    opened.push(mounted);
    const act = useActStore();

    expect(
      await mounted.api.removeFile('flux', 'E:/Models', 'text_encoders/mine.safetensors'),
    ).toBe(true);
    expect(deleteFile).toHaveBeenCalledWith({
      model: 'flux',
      root: 'E:/Models',
      path: 'text_encoders/mine.safetensors',
    });
    expect(mounted.api.forGoodAsk.open.value).toBe(false);
    expect((await act.flipLatest('undo')).kind).toBe('done');
    expect(undoDelete).toHaveBeenCalledWith({ holdId: 'hld_mine' });
  });

  describe('a file of his the Recycle Bin cannot hold', () => {
    const refusal = (reason: string) =>
      Object.assign(new Error('bin'), {
        code: 'CONFLICT',
        data: { reason, files: ['big.safetensors'], bytes: 20_000_000_000 },
      });
    const input = { model: 'flux', root: 'E:/Models', path: 'text_encoders/big.safetensors' };

    it.each(['recycle-too-big', 'recycle-off'])(
      'asks once on %s; «Видалити» sends the delete again for good, and the toast undoes it',
      async (reason) => {
        const deleteFile = vi
          .fn()
          .mockRejectedValueOnce(refusal(reason))
          .mockResolvedValueOnce(deleted('hld_big'));
        const undoDelete = vi.fn(() => Promise.resolve({}));
        const mounted = mountHooks(withModels({ deleteFile, undoDelete }), () => useModelDelete());
        opened.push(mounted);
        const ask = mounted.api.forGoodAsk;

        const removed = mounted.api.removeFile(input.model, input.root, input.path);
        await until(() => {
          expect(ask.open.value).toBe(true);
        });
        expect(ask.file.value).toEqual({ name: 'big.safetensors', bytes: 20_000_000_000 });
        expect(deleteFile).toHaveBeenCalledTimes(1);
        ask.confirm();

        expect(await removed).toBe(true);
        expect(deleteFile).toHaveBeenLastCalledWith({ ...input, forGood: true });
        expect((await useActStore().flipLatest('undo')).kind).toBe('done');
        expect(undoDelete).toHaveBeenCalledWith({ holdId: 'hld_big' });
      },
    );

    it('«Скасувати» in the ask moves nothing and leaves no row to undo', async () => {
      const deleteFile = vi.fn().mockRejectedValue(refusal('recycle-too-big'));
      const mounted = mountHooks(withModels({ deleteFile }), () => useModelDelete());
      opened.push(mounted);
      const act = useActStore();
      const rows = act.rows.length;

      const removed = mounted.api.removeFile(input.model, input.root, input.path);
      await until(() => {
        expect(mounted.api.forGoodAsk.open.value).toBe(true);
      });
      mounted.api.forGoodAsk.setOpen(false);

      expect(await removed).toBe(false);
      expect(deleteFile).toHaveBeenCalledTimes(1);
      expect(act.rows).toHaveLength(rows);
    });

    it('another refusal asks nothing', async () => {
      const deleteFile = vi
        .fn()
        .mockRejectedValue(
          Object.assign(new Error('busy'), { code: 'CONFLICT', data: { reason: 'busy' } }),
        );
      const mounted = mountHooks(withModels({ deleteFile }), () => useModelDelete());
      opened.push(mounted);

      expect(await mounted.api.removeFile(input.model, input.root, input.path)).toBe(false);
      expect(mounted.api.forGoodAsk.open.value).toBe(false);
    });
  });

  it('a delete that could not move the choice off its file says so as a failure that stays in the notices, and still undoes', async () => {
    const remove = vi.fn().mockResolvedValueOnce({ ...deleted('hld_stuck'), choiceStuck: true });
    const undoDelete = vi.fn(() => Promise.resolve({}));
    const base = makeFakeStudio().client as unknown as { llm: Record<string, unknown> };
    const client = {
      ...base,
      llm: { ...base.llm, delete: remove, undoDelete },
    } as unknown as StudioClient;
    const mounted = mountHooks(client, () => useModelDelete());
    opened.push(mounted);

    expect(
      await mounted.api.remove('llm', ['hf/o/r/q6.gguf'], { file: true, text: 'what it expected' }),
    ).toBe(true);

    const toast = toasts.at(-1);
    expect(toast?.failed).toBe(true);
    expect(toast?.text).toContain(w().web.features.modelDelete.choiceStuck);
    expect(toast?.text).not.toContain('what it expected');
    expect((await useActStore().flipLatest('undo')).kind).toBe('done');
    expect(undoDelete).toHaveBeenCalledWith({ holdId: 'hld_stuck' });
  });

  it('an undo that brought the files back but could not put the choice back says so as a failure that stays in the notices', async () => {
    const remove = vi.fn().mockResolvedValueOnce(deleted('hld_moved'));
    const undoDelete = vi.fn(() => Promise.resolve({ restored: [], choiceStuck: true }));
    const base = makeFakeStudio().client as unknown as { llm: Record<string, unknown> };
    const client = {
      ...base,
      llm: { ...base.llm, delete: remove, undoDelete },
    } as unknown as StudioClient;
    const mounted = mountHooks(client, () => useModelDelete());
    opened.push(mounted);
    expect(await mounted.api.remove('llm', ['hf/o/r/q6.gguf'], { file: true })).toBe(true);

    expect((await useActStore().flipLatest('undo')).kind).toBe('done');

    const toast = toasts.at(-1);
    expect(toast?.failed).toBe(true);
    expect(toast?.text).toBe(w().web.features.modelDelete.choiceNotBack);
  });

  it('a hand-placed LLM the Recycle Bin cannot hold is asked once and goes again for good', async () => {
    const refusal = Object.assign(new Error('bin'), {
      code: 'CONFLICT',
      data: { reason: 'recycle-off', files: ['mine.gguf'], bytes: 4_000_000_000 },
    });
    const remove = vi.fn().mockRejectedValueOnce(refusal).mockResolvedValueOnce(deleted('hld_llm'));
    const base = makeFakeStudio().client as unknown as { llm: Record<string, unknown> };
    const client = { ...base, llm: { ...base.llm, delete: remove } } as unknown as StudioClient;
    const mounted = mountHooks(client, () => useModelDelete());
    opened.push(mounted);

    const removed = mounted.api.remove('llm', ['mine/mine.gguf']);
    await until(() => {
      expect(mounted.api.forGoodAsk.open.value).toBe(true);
    });
    mounted.api.forGoodAsk.confirm();

    expect(await removed).toBe(true);
    expect(remove).toHaveBeenLastCalledWith({ id: 'mine/mine.gguf', forGood: true });
  });

  describe('a file other installed models need', () => {
    const input = { model: 'flux', root: 'E:/Models', path: 'vae/ae.safetensors' };
    const users = ['HiDream I1', 'OmniGen2'];

    it('asks once naming the models, and «Видалити» sends the delete with force, naming what it broke', async () => {
      const deleteFile = vi
        .fn()
        .mockResolvedValueOnce({ ...deleted('hld_ae'), broken: ['HiDream I1', 'OmniGen2'] });
      const mounted = mountHooks(withModels({ deleteFile }), () => useModelDelete());
      opened.push(mounted);
      const ask = mounted.api.sharedAsk;

      const removed = mounted.api.removeFile(input.model, input.root, input.path, users);
      await until(() => {
        expect(ask.open.value).toBe(true);
      });
      expect(ask.file.value).toEqual({ name: 'ae.safetensors', models: users });
      expect(deleteFile).not.toHaveBeenCalled();
      ask.confirm();

      expect(await removed).toBe(true);
      expect(deleteFile).toHaveBeenCalledTimes(1);
      expect(deleteFile).toHaveBeenCalledWith({ ...input, force: true });
      expect(mounted.api.note.value?.title).toBe('HiDream I1\nOmniGen2');
    });

    it('«Скасувати» in the ask sends nothing and leaves no row to undo', async () => {
      const deleteFile = vi.fn();
      const mounted = mountHooks(withModels({ deleteFile }), () => useModelDelete());
      opened.push(mounted);
      const rows = useActStore().rows.length;

      const removed = mounted.api.removeFile(input.model, input.root, input.path, users);
      await until(() => {
        expect(mounted.api.sharedAsk.open.value).toBe(true);
      });
      mounted.api.sharedAsk.setOpen(false);

      expect(await removed).toBe(false);
      expect(deleteFile).not.toHaveBeenCalled();
      expect(useActStore().rows).toHaveLength(rows);
    });
  });

  it('«Показати в теці» asks the studio to reveal the file as its catalog names it', async () => {
    const revealFile = vi.fn(() =>
      Promise.resolve({ path: { win: 'E:\\Models\\x.gguf', wsl: '/mnt/e/Models/x.gguf' } }),
    );
    const mounted = mountHooks(withModels({ revealFile }), () => useModelDelete());
    opened.push(mounted);

    expect(await mounted.api.reveal({ kind: 'llm', id: 'hf/acme/x/x.gguf' })).toBe(true);
    expect(revealFile).toHaveBeenCalledWith({ kind: 'llm', id: 'hf/acme/x/x.gguf' });
  });

  it('a hold that is over ends the row instead of failing it', async () => {
    const notFound = Object.assign(new Error('gone'), { code: 'NOT_FOUND' });
    const client = withModels({
      delete: () => Promise.resolve(deleted('hld_1')),
      undoDelete: () => Promise.reject(notFound),
    });
    const mounted = mountHooks(client, () => useModelDelete());
    opened.push(mounted);
    await mounted.api.remove('model', ['flux']);
    const act = useActStore();
    const outcome = await act.flipLatest('undo');
    expect(outcome.kind).toBe('dead');
  });

  it("an undo that failed midway asks again only for the holds that did not come back, in the failure's own words", async () => {
    let refuse = true;
    const undoDelete = vi.fn((input: { holdId: string }) =>
      input.holdId === 'hld_b' && refuse
        ? Promise.reject(Object.assign(new Error('clash'), { code: 'CONFLICT' }))
        : Promise.resolve({}),
    );
    const remove = (input: { id: string }) => Promise.resolve(deleted(`hld_${input.id}`));
    const mounted = mountHooks(withModels({ delete: remove, undoDelete }), () => useModelDelete());
    opened.push(mounted);
    await mounted.api.remove('model', ['a', 'b']);
    const act = useActStore();

    const failed = await act.flipLatest('undo');
    expect(failed).toMatchObject({ kind: 'failed', error: expect.any(ActRefused) as ActRefused });
    refuse = false;
    expect((await act.flipLatest('undo')).kind).toBe('done');

    // the last delete comes back first, so each puts back the choice the one before it left
    expect(undoDelete.mock.calls.map(([input]) => input.holdId)).toEqual([
      'hld_b',
      'hld_a',
      'hld_b',
    ]);
  });

  it('a redo that failed midway keeps the holds of the files it deleted and goes on with the rest', async () => {
    let calls = 0;
    const remove = vi.fn((input: { id: string }) => {
      calls += 1;
      // the second delete of the redo (the 4th call: 2 first, then 2 again) fails once
      return calls === 4
        ? Promise.reject(new Error('busy'))
        : Promise.resolve(deleted(`hld_${input.id}_${String(calls)}`));
    });
    const undoDelete = vi.fn(() => Promise.resolve({}));
    const mounted = mountHooks(withModels({ delete: remove, undoDelete }), () => useModelDelete());
    opened.push(mounted);
    await mounted.api.remove('model', ['a', 'b']);
    const act = useActStore();
    await act.flipLatest('undo');
    expect((await act.flipLatest('redo')).kind).toBe('failed');
    expect((await act.flipLatest('redo')).kind).toBe('done');
    // `a` was deleted once by the failed redo and not again by the retry; `b` only by the retry
    expect(remove.mock.calls.map(([input]) => input.id)).toEqual(['a', 'b', 'a', 'b', 'b']);
    await act.flipLatest('undo');
    expect(undoDelete).toHaveBeenCalledWith({ holdId: 'hld_b_5' });
    expect(undoDelete).toHaveBeenLastCalledWith({ holdId: 'hld_a_3' });
  });
});
