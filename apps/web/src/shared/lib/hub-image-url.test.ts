import { describe, expect, it } from 'vitest';

import { hubImageSrcset, hubImageUrl } from './hub-image-url.ts';

const path = `/hub/images/${'a'.repeat(32)}`;

describe('hubImageUrl', () => {
  it('is the original without options', () => {
    expect(hubImageUrl(path)).toBe(path);
    expect(hubImageUrl(path, {})).toBe(path);
  });

  it('asks for a preview of each size the studio serves', () => {
    expect(hubImageUrl(path, { w: 256 })).toBe(`${path}?w=256`);
    expect(hubImageUrl(path, { w: 768 })).toBe(`${path}?w=768`);
    expect(hubImageUrl(path, { w: 1600 })).toBe(`${path}?w=1600`);
  });
});

describe('hubImageSrcset', () => {
  it('offers the 256 and the 768 preview by width', () => {
    expect(hubImageSrcset(path)).toBe(`${path}?w=256 256w, ${path}?w=768 768w`);
  });
});
