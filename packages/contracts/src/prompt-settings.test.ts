import { describe, expect, it } from 'vitest';

import { areaRouteOf } from './prompt-settings.ts';

describe('the route of an area', () => {
  it('a typed prompt goes as it is, a «Задум» goes through the assistant, else the kind`s switch decides', () => {
    const routes = { edit: false, remove: true };
    expect(areaRouteOf(routes, 'remove', { prompt: 'a tree', idea: 'a rock' })).toBe('typed');
    expect(areaRouteOf(routes, 'edit', { prompt: '', idea: 'a rock' })).toBe('assistant');
    expect(areaRouteOf(routes, 'remove', { prompt: ' ', idea: '' })).toBe('assistant');
    expect(areaRouteOf(routes, 'edit', { prompt: '', idea: '' })).toBe('ready');
  });

  it('a kind with no switch of its profile follows today`s defaults: remove off, fix off, detail on', () => {
    const empty = { prompt: '', idea: '' };
    expect(areaRouteOf(undefined, 'remove', empty)).toBe('ready');
    expect(areaRouteOf(undefined, 'edit', empty)).toBe('ready');
    expect(areaRouteOf(undefined, 'detail', empty)).toBe('assistant');
  });
});
