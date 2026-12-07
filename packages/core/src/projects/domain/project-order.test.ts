import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { orderProjects } from './project-order.ts';

import type { ProjectEntry } from '@onart/contracts';

const entry = (id: string, extra: Partial<ProjectEntry> = {}): ProjectEntry => ({
  id: `prj_${id}`,
  slug: id,
  name: id,
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: { win: 'E:\\x', wsl: '/mnt/e/x' },
  createdAt: '2026-10-01T00:00:00.000Z',
  activeAt: '2026-10-01T00:00:00.000Z',
  frames: 0,
  ...extra,
});

const ids = (entries: ProjectEntry[]): string[] => entries.map((e) => e.slug);

const places = (...pairs: [string, number][]): Map<ProjectEntry['id'], number> =>
  new Map(pairs.map(([id, place]) => [`prj_${id}`, place]));

describe('orderProjects', () => {
  it('puts the pinned first, each block by place, higher first', () => {
    const out = orderProjects(
      [
        entry('recent'),
        entry('late', { pinnedAt: '2026-10-05T00:00:00.000Z' }),
        entry('early', { pinnedAt: '2026-10-02T00:00:00.000Z' }),
        entry('older'),
      ],
      places(['recent', 9], ['late', 1], ['early', 4], ['older', 3]),
    );
    // the pin time does not rank the pinned: the user's own place does
    expect(ids(out)).toEqual(['early', 'late', 'recent', 'older']);
  });

  it('ignores activity and creation time, breaks a tie by id and puts a project without a place last', () => {
    const out = orderProjects(
      [
        entry('hot', { activeAt: '2026-10-18T00:00:00.000Z' }),
        entry('b'),
        entry('a'),
        entry('none'),
        entry('new', { createdAt: '2026-10-09T00:00:00.000Z' }),
      ],
      places(['hot', 1], ['b', 2], ['a', 2], ['new', 5]),
    );
    expect(ids(out)).toEqual(['new', 'a', 'b', 'hot', 'none']);
  });

  it('does not change its input', () => {
    const input = [entry('x'), entry('y', { pinnedAt: '2026-10-02T00:00:00.000Z' })];
    orderProjects(input, places(['x', 1], ['y', 2]));
    expect(ids(input)).toEqual(['x', 'y']);
  });
});
