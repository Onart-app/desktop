import { describe, expect, it } from 'vitest';

import { pack, unpack } from './session-frame.ts';

describe('a session file’s layout', () => {
  it('gives back the metadata and the picture it was packed from, a ref’s empty metadata too', () => {
    const image = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0, 255, 7);

    expect(unpack(pack('{"prompt":"café"}', image))).toEqual({ meta: '{"prompt":"café"}', image });
    expect(unpack(pack('', image))).toEqual({ meta: '', image });
  });

  it('refuses bytes too short for their own metadata length', () => {
    const whole = pack('{"a":1}', Uint8Array.of(1, 2, 3));

    expect(() => unpack(whole.subarray(0, 6))).toThrow('damaged');
    expect(() => unpack(Uint8Array.of(0, 0))).toThrow('damaged');
  });
});
