import { describe, expect, it } from 'vitest';

import { placeInRoot, rootOfFolders } from './onart-root.ts';

describe('rootOfFolders', () => {
  it('is the folder that holds both, however they are spelled', () => {
    expect(rootOfFolders('E:\\Studio\\models', 'e:/studio/engines/')).toBe('E:\\Studio');
  });

  it('is none for folders of different parents, and for the top of a drive', () => {
    expect(rootOfFolders('E:\\Studio\\models', 'F:\\Engines')).toBeUndefined();
    expect(rootOfFolders('E:\\models', 'E:\\engines')).toBeUndefined();
  });
});

describe('placeInRoot', () => {
  it('keeps the path below the root', () => {
    expect(placeInRoot('E:\\Studio', 'E:\\Studio\\engines\\comfy\\', 'F:\\New')).toBe(
      'F:\\New\\engines\\comfy',
    );
  });

  it('answers none for a folder that lies elsewhere', () => {
    expect(placeInRoot('E:\\Studio', 'E:\\Studiox\\models', 'F:\\New')).toBeUndefined();
  });
});
