import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { effectivePicks, pickCell, pickOfChange } from './cell-view.ts';
import { helperRow } from '../../testing/helper-row.ts';

import type { MenuEntry } from '../../shared/ui/index.ts';

const REAL = helperRow({
  id: 'upscaler:RealESRGAN_x4plus.pth',
  name: 'Real-ESRGAN x4plus',
  file: 'RealESRGAN_x4plus.pth',
  crown: false,
  advised: false,
  state: { state: 'present', name: 'x' },
});

/** The words of a menu: a row's label, a section's head, `sep` for a divider. */
const words = (entries: readonly MenuEntry[]): string[] =>
  entries.map((entry) =>
    typeof entry === 'string' ? entry : 'head' in entry ? entry.head : entry.label,
  );

describe('the cell of a kind', () => {
  it('reads «немає» with «Немає моделей», a divider and the way to the catalog when none is installed, never offering the default', () => {
    const cell = pickCell('upscaler', [helperRow()], undefined, undefined);
    expect(cell.value).toEqual([]);
    expect(cell.chosen).toBeUndefined();
    expect(cell.state).toEqual({ absent: false, word: null });
    expect(words(cell.entries)).toEqual([
      w().web.entities.helpers.noModels,
      'sep',
      w().web.entities.helpers.findInCatalog,
    ]);
  });

  it('lists only what is installed: with nothing picked it runs the studio’s own model when that is installed, and reads «немає» otherwise', () => {
    const crown = helperRow({ state: { state: 'present', name: 'x' } });
    const own = pickCell('upscaler', [crown, REAL], undefined, undefined);
    expect(own.summary).toBe('Remacri');
    expect(own.value).toEqual(['file:4x_foolhardy_Remacri.pth']);
    expect(own.state).toEqual({ absent: false, word: null });
    expect(words(own.entries)).toEqual(['Remacri', 'Real-ESRGAN x4plus']);

    // another model is installed but he chose none and the studio's own is not here: nothing is chosen for him
    const none = pickCell('upscaler', [helperRow(), REAL], undefined, undefined);
    expect(none.value).toEqual([]);
    expect(none.chosen).toBeUndefined();
    expect(words(none.entries)).toEqual(['Real-ESRGAN x4plus']);
  });

  it('chooses the picked file; one that went missing keeps its own marked row and says its percent while it downloads', () => {
    const picks = { upscaler: 'realesrgan_x4plus.pth', degrid: 'off' } as const;
    const here = pickCell('upscaler', [helperRow(), REAL], picks, undefined);
    expect(here.summary).toBe('Real-ESRGAN x4plus');
    expect(here.value).toEqual(['file:RealESRGAN_x4plus.pth']);
    expect(here.state).toEqual({ absent: false, word: null });

    const fetching = helperRow({
      id: 'upscaler:Other.pth',
      name: 'Other',
      file: 'Other.pth',
      crown: false,
      state: { state: 'downloading', received: 1, total: 4, percent: 25 },
    });
    const cell = pickCell('upscaler', [REAL], { upscaler: 'Other.pth' }, fetching);
    expect(cell.state).toEqual({ absent: true, word: '25%' });
    expect(words(cell.entries)).toEqual(['Real-ESRGAN x4plus', 'Other']);
  });

  it('keeps a picked file nothing lists readable, and still leads to the catalog when nothing is installed', () => {
    const cell = pickCell('cutout', [], { cutout: 'sub/mine.safetensors' }, undefined);
    expect(cell.summary).toBe('mine');
    expect(cell.value).toEqual(['file:sub/mine.safetensors']);
    expect(cell.state).toEqual({ absent: true, word: null });
  });

  it('runs the first installed restorer with none picked (the studio has none of its own), and reads «немає» with none installed', () => {
    const clean = (file: string, here: boolean) =>
      helperRow({
        id: `restorer:${file}`,
        kind: 'restorer',
        name: file,
        file,
        scale: 1,
        crown: false,
        advised: false,
        state: here ? { state: 'present', name: file } : { state: 'missing' },
      });
    const rows = [
      clean('1x_missing.pth', false),
      clean('1x_DeJPG.pth', true),
      clean('1x_Noise.pth', true),
    ];
    const cell = pickCell('restorer', rows, undefined, undefined);
    expect(cell.value).toEqual(['file:1x_DeJPG.pth']);
    expect(pickCell('restorer', rows.slice(0, 1), undefined, undefined).value).toEqual([]);
  });

  it('reads a ×1 model an older pick named as the upscaler as the restorer’s pick, and the upscaler’s as its default', () => {
    const cleaner = helperRow({
      id: 'restorer:1x_DeJPG.pth',
      kind: 'restorer',
      file: '1x_DeJPG.pth',
    });
    expect(effectivePicks({ upscaler: '1x_dejpg.pth', degrid: 'auto' }, [cleaner])).toEqual({
      degrid: 'auto',
      restorer: '1x_dejpg.pth',
    });
    // a pick that names no restorer, or one beside the restorer's own, stays as it is
    const picks = { upscaler: 'RealESRGAN_x4plus.pth', degrid: 'auto' } as const;
    expect(effectivePicks(picks, [cleaner])).toBe(picks);
  });

  it('reads the pick from what the menu added: a file, or nothing', () => {
    const before = ['file:a.pth'];
    expect(pickOfChange(['file:b.pth'], before)).toBe('b.pth');
    expect(pickOfChange(['file:a.pth'], before)).toBeNull();
  });
});
