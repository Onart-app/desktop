import { describe, expect, it } from 'vitest';

import { makeBuildTrash } from './build-trash.ts';

import type { RecyclerVerdict } from '@onart/core';

/** A trash over a bin that answers `verdict` and a PowerShell that answers `answer`, with the scripts it was given. */
const trashOver = (verdict: RecyclerVerdict, answer = 'ok') => {
  const sent: Readonly<Record<string, string>>[] = [];
  const trash = makeBuildTrash({
    measure: () => Promise.resolve(9_000_000_000),
    check: () => Promise.resolve(verdict),
    runPowerShell: (_script, env) => {
      sent.push(env ?? {});
      return Promise.resolve(answer);
    },
  });
  return { trash, sent };
};

describe('makeBuildTrash', () => {
  it('sends a whole build folder to the Recycle Bin of its drive', async () => {
    const { trash, sent } = trashOver('ok');
    expect(await trash('F:\\Studio\\comfy-v0.44.2-6203a06e-2')).toBe('recycled');
    expect(sent).toEqual([{ ONART_RECYCLE_FOLDER: 'F:\\Studio\\comfy-v0.44.2-6203a06e-2' }]);
  });

  it('leaves a build the bin cannot hold where it is, never deleting it', async () => {
    const { trash, sent } = trashOver('too-big');
    expect(await trash('F:\\Studio\\comfy-v1')).toBe('kept');
    expect(sent).toEqual([]);
  });

  it('answers kept when the bin refuses the folder', async () => {
    const { trash } = trashOver('ok', 'IOException');
    expect(await trash('F:\\Studio\\comfy-v1')).toBe('kept');
  });
});
