import { describe, expect, it } from 'vitest';

import { fakePng } from '../testing/fakes-agent.ts';
import { parseClip, pngSize } from './handlers-shot.ts';

describe('pngSize', () => {
  it('reads the size from the IHDR chunk', () => {
    expect(pngSize(fakePng(1170, 2532))).toEqual({ width: 1170, height: 2532 });
    // A view into a larger buffer is read from its own offset.
    const inner = new Uint8Array(40);
    inner.set(fakePng(7, 9), 5);
    expect(pngSize(inner.subarray(5))).toEqual({ width: 7, height: 9 });
  });

  it('answers undefined for bytes that are no PNG, or too short', () => {
    expect(pngSize(new Uint8Array())).toBeUndefined();
    expect(pngSize(new Uint8Array(40))).toBeUndefined();
    expect(pngSize(fakePng(1, 1).subarray(0, 23))).toBeUndefined();
    expect(
      pngSize(new TextEncoder().encode('<html>not a picture at all, sorry</html>')),
    ).toBeUndefined();
  });
});

describe('parseClip', () => {
  it('reads x,y,width,height', () => {
    expect(parseClip('10,20,300,200')).toEqual({ x: 10, y: 20, width: 300, height: 200 });
    expect(parseClip(' 0 , -5 , 1.5 , 2 ')).toEqual({ x: 0, y: -5, width: 1.5, height: 2 });
  });

  it('refuses anything else', () => {
    for (const raw of [
      '',
      '1,2,3',
      '1,2,3,4,5',
      'a,b,c,d',
      '0,0,0,10',
      '0,0,10,-1',
      '1,2,Infinity,4',
    ]) {
      expect([raw, parseClip(raw)]).toEqual([raw, undefined]);
    }
  });
});
