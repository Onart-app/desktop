import { describe, expect, it } from 'vitest';

import { restartRefusals } from './restart.ts';

describe('restartRefusals', () => {
  it('lets an idle studio restart and gives a reason for each thing in flight, naming no kind of unsaved work', () => {
    expect(restartRefusals({ busy: false, downloads: 0 })).toEqual([]);
    const all = restartRefusals({ busy: true, downloads: 2, unsaved: true });
    expect(all).toHaveLength(3);
    expect(all.join(' ')).not.toMatch(/anonymous/i);
  });
});
