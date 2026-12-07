import { describe, expect, it } from 'vitest';

import { ModelSourceSchema } from '@onart/contracts';

import { pinnedUrl } from '../../hub/index.ts';
import { installPlan, loraFilesOf, safetensorsCount } from './files.ts';

const SHA = 'a'.repeat(64);

describe('loraFilesOf', () => {
  it('keeps downloadable .safetensors files and nothing else', () => {
    const files = loraFilesOf([
      { path: 'a.safetensors', bytes: 10, sha256: SHA },
      { path: 'a.gguf', bytes: 5, sha256: SHA },
      { path: 'nohash.safetensors', bytes: 9 },
    ]);

    expect(files.map((file) => file.path)).toEqual(['a.safetensors']);
  });

  it('counts the .safetensors siblings of a list call', () => {
    expect(
      safetensorsCount([{ path: 'a.safetensors' }, { path: 'b.bin' }, { path: 'c.SafeTensors' }]),
    ).toBe(2);
  });
});

describe('installPlan', () => {
  it('puts a file under loras/hf/<owner>/<repo> and names it as loras.list will', () => {
    expect(installPlan('owner/Repo', 'v2/lite/x.safetensors')).toEqual({
      folder: 'loras/hf/owner/Repo/v2/lite',
      name: 'x.safetensors',
      catalogName: 'hf\\owner\\Repo\\v2\\lite\\x.safetensors',
    });
  });

  it('makes a folder that passes the ModelSource rule', () => {
    const source = ModelSourceSchema.safeParse({
      url: pinnedUrl('o/r', 'b'.repeat(40), 'a/b.safetensors'),
      bytes: 1,
      sha256: SHA,
      folder: installPlan('o/r', 'a/b.safetensors').folder,
    });
    expect(source.success).toBe(true);
  });
});
