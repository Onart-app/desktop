import { describe, expect, it } from 'vitest';

import { GUARD_ROUTE, guardLocation, guardTarget } from './guard-route.ts';

describe('where the guard page leads', () => {
  it('goes where the person was heading', () => {
    expect(guardTarget('/p/prj_1')).toBe('/p/prj_1');
    expect(guardTarget('/p/prj_1?frame=frm_2&settings=network')).toBe(
      '/p/prj_1?frame=frm_2&settings=network',
    );
    expect(guardTarget(['/trash', '/x'])).toBe('/trash');
  });

  it('falls back to the front page for anything that is not a path of the app', () => {
    for (const bad of [
      undefined,
      null,
      '',
      'p/prj_1',
      '//evil.example',
      '/\\evil.example',
      'https://evil.example',
      42,
    ]) {
      expect(guardTarget(bad)).toBe('/');
    }
  });

  it('never returns to the guard itself', () => {
    expect(guardTarget('/guard')).toBe('/');
    expect(guardTarget('/guard?to=%2Ftrash')).toBe('/');
  });

  it('builds the location of the guard route that remembers the page', () => {
    expect(guardLocation('/p/prj_1?frame=frm_2')).toEqual({
      name: GUARD_ROUTE,
      query: { to: '/p/prj_1?frame=frm_2' },
    });
    expect(guardLocation('/guard').query.to).toBe('/');
  });
});
