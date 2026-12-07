import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';

import { recentFirst, useRecentProjects } from './recent-projects.ts';

import type { ProjectId } from '@onart/contracts';

const id = (n: number): ProjectId => `prj_${String(n).padStart(10, '0')}`;
/** Projects P1…P6 in the panel's order. */
const all = [1, 2, 3, 4, 5, 6].map((n) => ({ id: id(n) }));
const order = (list: { id: ProjectId }[]): number[] =>
  list.map((project) => Number(project.id.slice(-2)));

describe('recentFirst', () => {
  it('stands the used projects on top, newest first, and the rest in the panel’s order', () => {
    const list = recentFirst(all, [id(4), id(2)], null);

    expect(order(list)).toEqual([4, 2, 1, 3, 5, 6]);
  });

  it('skips a used project that is not offered and the hidden one, and shows at most three', () => {
    const list = recentFirst(all, [id(9), id(3), id(1), id(5), id(6)], id(3));

    expect(order(list)).toEqual([1, 5, 6, 2, 4]);
  });
});

describe('the used projects', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('puts the project used again in front instead of listing it twice', () => {
    const recent = useRecentProjects();
    recent.note(id(1));
    recent.note(id(2));
    recent.note(id(1));

    expect(recent.ids).toEqual([id(1), id(2)]);
  });
});
