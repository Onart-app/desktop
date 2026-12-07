import { describe, expect, it } from 'vitest';

import { servedDoc } from './doc-images.ts';
import { makeThumbIndex } from './thumb-index.ts';

import type { Doc } from '@onart/contracts';

const HF = 'https://huggingface.co/acme/ink/resolve/main/a.png';

describe('servedDoc', () => {
  it('gives the pictures the studio can fetch (Hugging Face) a path it serves, and no other picture one', () => {
    const doc: Doc = [
      { t: 'image', src: HF, alt: 'own' },
      { t: 'image', src: 'https://img.shields.io/badge/x.svg', alt: 'badge' },
      {
        t: 'list',
        ordered: false,
        items: [
          [
            {
              t: 'p',
              children: [
                {
                  t: 'link',
                  href: 'https://example.com',
                  children: [{ t: 'image', src: HF, alt: 'in a link' }],
                },
              ],
            },
          ],
        ],
      },
    ];
    const thumbs = makeThumbIndex();

    const served = servedDoc(doc, thumbs);

    const first = served[0];
    expect(
      first?.t === 'image'
        ? thumbs.urlOf(first.thumb?.slice('/hub/images/'.length) ?? '')
        : undefined,
    ).toBe(HF);
    expect(served[1]).toEqual(doc[1]);
    expect(JSON.stringify(served[2])).toContain('/hub/images/');
  });
});
