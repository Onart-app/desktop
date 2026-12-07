import { describe, expect, it } from 'vitest';

import { makeOpenKnownFolder } from './open-known-folder.ts';

describe('makeOpenKnownFolder', () => {
  const opened: string[] = [];
  const open = makeOpenKnownFolder({
    known: () => ['E:\\out', 'E:\\models\\'],
    open: (path) => Promise.resolve(void opened.push(path)),
  });

  it('opens a folder the studio names, whatever its case and closing separator', async () => {
    expect(await open('e:\\MODELS')).toEqual({ opened: true });
    expect(opened).toEqual(['e:\\MODELS']);
  });

  it('refuses any other path as not found and opens nothing', async () => {
    opened.length = 0;
    await expect(open('C:\\Windows')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(opened).toEqual([]);
  });
});
