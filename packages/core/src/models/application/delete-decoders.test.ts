import { describe, expect, it } from 'vitest';

import { decoderKeysInUse, HELPER_KIND_TABLE } from '../../helper-hub/index.ts';
import { makeManualTimers } from '../../system/testing/index.ts';
import { makeFakeRecycler, makeMemoryHolding } from '../testing/index.ts';
import { makeDeleteFiles } from './delete-files.ts';
import { helperInventory } from './deletion-inventory.ts';

const FOLDER = HELPER_KIND_TABLE['preview-decoder'].folder;

/** A decoder file the studio downloaded, of the helper row `preview-decoder:<file>`. */
const decoder = (file: string) => ({
  ids: [`preview-decoder:${file}`],
  folder: FOLDER,
  file,
  root: 'E:/Models',
  readOnly: false,
  bytes: 9,
  sha256: 'a'.repeat(64),
  owned: true,
});

/** The delete over two decoder files while the jobs `previewing` (the decoder of each previewing model) run. */
const build = (previewing: Parameters<typeof decoderKeysInUse>[1]) => {
  const holding = makeMemoryHolding();
  const part = helperInventory([decoder('taesdxl_decoder.pth'), decoder('taef1_decoder.pth')]);
  const deletion = makeDeleteFiles({
    inventory: () =>
      Promise.resolve({
        ...part,
        busy: new Set(decoderKeysInUse(part, previewing)),
        active: new Set(),
      }),
    holding,
    recycler: makeFakeRecycler(),
    cleanup: () => Promise.resolve(),
    profilesNaming: () => [],
    changed: () => undefined,
    timers: makeManualTimers(),
    onError: (error) => {
      throw error;
    },
  });
  return { deletion, holding };
};

describe('the delete of a preview decoder', () => {
  it('refuses while a job previews with it and takes nothing, and takes another family’s decoder or any once no job does', async () => {
    const { deletion, holding } = build([{ name: 'taesdxl_decoder' }]);
    await expect(
      deletion.deleteModel('helper', 'preview-decoder:taesdxl_decoder.pth'),
    ).rejects.toMatchObject({ code: 'CONFLICT', details: { reason: 'busy' } });
    expect(holding.holds.size).toBe(0);

    expect(await deletion.deleteModel('helper', 'preview-decoder:taef1_decoder.pth')).toMatchObject(
      { removed: [{ name: 'taef1_decoder.pth' }] },
    );

    const idle = build([]);
    expect(
      await idle.deletion.deleteModel('helper', 'preview-decoder:taesdxl_decoder.pth'),
    ).toMatchObject({ removed: [{ name: 'taesdxl_decoder.pth' }] });
  });
});
