import { HELPER_KINDS, helperIdOf, NOBG_ARCHITECTURE, parseHelperId } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { HELPER_KIND_TABLE, kindOfTarget, SCANNED_KINDS } from './kinds.ts';

describe('the helper kinds table', () => {
  it('holds every kind a row id can name, and a folder two kinds read is scanned once', () => {
    for (const kind of HELPER_KINDS) {
      expect(HELPER_KIND_TABLE[kind].kind).toBe(kind);
      expect(parseHelperId(helperIdOf(kind, 'a/b.pth'))).toEqual({ kind, file: 'a/b.pth' });
      expect(kindOfTarget(HELPER_KIND_TABLE[kind].target)).toBe(kind);
    }
    const folders = SCANNED_KINDS.map((kind) => HELPER_KIND_TABLE[kind].folder);
    expect(new Set(folders).size).toBe(folders.length);
    expect(SCANNED_KINDS).not.toContain('restorer');
  });

  it('runs a cut-out on InSPyReNet by its checkpoint name, on nobg by its architecture, else on the stock BiRefNet', () => {
    const { runnerOf } = HELPER_KIND_TABLE.cutout;
    expect(runnerOf('ckpt_base.pth')).toBe('inspyrenet');
    expect(runnerOf('ckpt_base.pth', NOBG_ARCHITECTURE)).toBe('inspyrenet');
    expect(runnerOf('hf/feyninc/FeyNobg/model.safetensors', NOBG_ARCHITECTURE)).toBe('nobg');
    expect(runnerOf('birefnet.safetensors')).toBe('birefnet');
    expect(runnerOf('model.safetensors', 'birefnet')).toBe('birefnet');
  });
});
