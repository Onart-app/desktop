import { describe, expect, it } from 'vitest';

import { repoDownloadOf } from './repo-download.ts';

describe('repoDownloadOf', () => {
  it('adds the files in flight: a running one by its bytes so far, a queued one by none', () => {
    expect(
      repoDownloadOf([
        { bytes: 1000, state: { state: 'downloading', received: 500, total: 1000, percent: 50 } },
        { bytes: 3000, state: { state: 'queued' } },
        { bytes: 9000, state: { state: 'present', name: 'x' } },
        { bytes: 2000, state: { state: 'missing' } },
      ]),
    ).toEqual({ received: 500, total: 4000, percent: 12 });
  });

  it('says nothing when no file is in flight', () => {
    expect(repoDownloadOf([{ bytes: 1, state: { state: 'missing' } }])).toBeUndefined();
  });
});
