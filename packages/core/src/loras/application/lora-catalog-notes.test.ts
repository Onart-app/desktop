import { describe, expect, it } from 'vitest';

import {
  makeMemoryLoraFiles,
  makeMemoryLoraHashCache,
  makeMemoryLoraOrigins,
  makeMemoryLoraTriggers,
  qwenLikeHeader,
} from '../../testing/index.ts';
import { makeLoraCatalog } from './lora-catalog.ts';

const DESKTOP = 'C:\\Models\\loras';

const setup = () => {
  const files = makeMemoryLoraFiles();
  const catalog = makeLoraCatalog({
    files,
    hashes: makeMemoryLoraHashCache(),
    triggers: makeMemoryLoraTriggers(),
    origins: makeMemoryLoraOrigins(),
    folders: () => [DESKTOP],
  });
  return { files, catalog };
};

describe("the file's own notes", () => {
  it('joins modelspec.description and usage_hint, cut to 600 characters', async () => {
    const { files, catalog } = setup();
    const metadata = {
      'modelspec.description': '  Dark   ink wash.\n',
      'modelspec.usage_hint': `Describe brush texture. ${'x'.repeat(700)}`,
    };
    files.put(`${DESKTOP}\\ink.safetensors`, {
      header: qwenLikeHeader({ metadata }),
      content: 'i',
    });

    const notes = await catalog.notes('INK');

    expect(notes?.startsWith('Dark ink wash. Describe brush texture.')).toBe(true);
    expect(notes).toHaveLength(600);
  });

  it('is undefined for a file with no such metadata, an unknown name and an unreadable header', async () => {
    const { files, catalog } = setup();
    files.put(`${DESKTOP}\\plain.safetensors`, { header: qwenLikeHeader(), content: 'p' });
    files.put(`${DESKTOP}\\broken.safetensors`, { header: 'not safetensors', content: 'b' });
    const notes = await Promise.all(
      ['plain', 'missing', 'broken'].map((name) => catalog.notes(name)),
    );

    expect(notes).toEqual([undefined, undefined, undefined]);
  });
});
