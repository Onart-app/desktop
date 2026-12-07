import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  inOrderOf,
  needsMore,
  projectSections,
  RECENT_PAGE,
  sectionLabels,
} from './project-sections.ts';

import type { ProjectEntry } from '@onart/contracts';

const entry = (n: number, pinnedAt?: string): ProjectEntry => ({
  id: `prj_${String(n).padStart(10, '0')}`,
  slug: `p${String(n)}`,
  name: `P${String(n)}`,
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: { win: 'E:\\o', wsl: '/mnt/e/o' },
  createdAt: '2026-10-17T10:00:00.000Z',
  activeAt: '2026-10-17T10:00:00.000Z',
  frames: 0,
  ...(pinnedAt === undefined ? {} : { pinnedAt }),
});

const many = (n: number): ProjectEntry[] => Array.from({ length: n }, (_, i) => entry(i + 1));

describe('projectSections', () => {
  it('splits the pinned from the rest and never repeats a pinned project in the recent ones', () => {
    const list = [entry(1, 'a'), entry(2), entry(3, 'b'), entry(4)];

    const sections = projectSections(list, RECENT_PAGE);

    expect(sections.pinned.map((one) => one.slug)).toEqual(['p1', 'p3']);
    expect(sections.recent.map((one) => one.slug)).toEqual(['p2', 'p4']);
    expect(sections.more).toBe(false);
  });

  it('cuts the recent rows to the window, all the pinned ones drawn', () => {
    const list = [entry(900, 'a'), ...many(120)];

    const sections = projectSections(list, 50);

    expect(sections.pinned).toHaveLength(1);
    expect(sections.recent).toHaveLength(50);
    expect(sections.recentTotal).toBe(120);
    expect(sections.more).toBe(true);
    expect(projectSections(list, 150).more).toBe(false);
  });
});

describe('sectionLabels', () => {
  it('shows no label until a project is pinned', () => {
    expect(sectionLabels(projectSections(many(3), 50))).toEqual({ pinned: false, recent: false });
  });

  it('labels both sections once something is pinned and rows are under each', () => {
    expect(sectionLabels(projectSections([entry(1, 'a'), entry(2)], 50))).toEqual({
      pinned: true,
      recent: true,
    });
  });

  it('shows only «Закріплені» when every project is pinned', () => {
    expect(sectionLabels(projectSections([entry(1, 'a'), entry(2, 'b')], 50))).toEqual({
      pinned: true,
      recent: false,
    });
  });
});

describe('needsMore', () => {
  it('asks for more when less than a screen is left below the view', () => {
    expect(needsMore(0, 600, 1200)).toBe(true);
    expect(needsMore(0, 600, 1201)).toBe(false);
    expect(needsMore(700, 600, 1900)).toBe(true);
  });

  it('never asks while the scroller has no height (a hidden panel)', () => {
    expect(needsMore(0, 0, 0)).toBe(false);
    expect(needsMore(0, 0, 5000)).toBe(false);
  });
});

describe('inOrderOf', () => {
  it('keeps the frozen order with the fresh entries, drops the gone and appends the new', () => {
    const [a, b, c] = many(3) as [ProjectEntry, ProjectEntry, ProjectEntry];
    const renamed = { ...b, name: 'Renamed' };
    const d = entry(4);

    const result = inOrderOf([d, c, renamed], [a.id, b.id, c.id]);

    expect(result.map((one) => one.name)).toEqual(['Renamed', 'P3', 'P4']);
  });
});
