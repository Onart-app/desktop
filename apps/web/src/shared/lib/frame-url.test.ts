import { describe, expect, it } from 'vitest';

import { frameFileUrl } from './frame-url.ts';

import type { FrameId } from '@onart/contracts';

const id = 'frm_0123456789' as FrameId;

describe('frameFileUrl', () => {
  it('is the stored PNG without options', () => {
    expect(frameFileUrl(id)).toBe('/files/frm_0123456789');
    expect(frameFileUrl(id, {})).toBe('/files/frm_0123456789');
  });

  it('asks for a preview width', () => {
    expect(frameFileUrl(id, { w: 1600 })).toBe('/files/frm_0123456789?w=1600');
  });

  it('asks for an export format, as a download or not', () => {
    expect(frameFileUrl(id, { format: 'webp' })).toBe('/files/frm_0123456789?format=webp');
    expect(frameFileUrl(id, { format: 'jpeg', download: true })).toBe(
      '/files/frm_0123456789?format=jpeg&download=1',
    );
  });

  it('downloads the stored PNG', () => {
    expect(frameFileUrl(id, { download: true })).toBe('/files/frm_0123456789?download=1');
  });
});
