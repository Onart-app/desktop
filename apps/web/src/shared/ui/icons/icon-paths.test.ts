import { describe, expect, it } from 'vitest';

import { iconMaskPaths, maskPaths, toPathData } from './icon-paths.ts';
import { ICON_NAMES, iconEntry } from './registry.ts';

describe('toPathData', () => {
  it('draws a circle from its right-most point, clockwise, its last arc ending where it began', () => {
    expect(toPathData('circle', { cx: 9, cy: 9, r: 2 })).toBe(
      'M11 9A2 2 0 0 1 9 11A2 2 0 0 1 7 9A2 2 0 0 1 9 7A2 2 0 0 1 11 9Z',
    );
  });

  it('draws an ellipse with its two radii, and nothing for an empty one', () => {
    expect(toPathData('ellipse', { cx: 12, cy: 10, rx: 4, ry: 2 })).toBe(
      'M16 10A4 2 0 0 1 12 12A4 2 0 0 1 8 10A4 2 0 0 1 12 8A4 2 0 0 1 16 10Z',
    );
    expect(toPathData('ellipse', { cx: 12, cy: 10, rx: 0, ry: 2 })).toBe('');
  });

  it('draws a rect from the end of its top-left corner, clockwise, with its corners as arcs', () => {
    expect(toPathData('rect', { x: 3, y: 5, width: 18, height: 14, rx: 2 })).toBe(
      'M5 5H19A2 2 0 0 1 21 7V17A2 2 0 0 1 19 19H5A2 2 0 0 1 3 17V7A2 2 0 0 1 5 5Z',
    );
    expect(toPathData('rect', { x: 1, y: 2, width: 4, height: 3 })).toBe('M1 2H5V5H1Z');
  });

  it('resolves the corner radii as the browser does: a missing one takes the other, and each stops at half its own side', () => {
    expect(toPathData('rect', { x: 0, y: 0, width: 10, height: 4, ry: 1 })).toBe(
      toPathData('rect', { x: 0, y: 0, width: 10, height: 4, rx: 1, ry: 1 }),
    );
    expect(toPathData('rect', { x: 0, y: 0, width: 10, height: 4, rx: 9 })).toBe(
      toPathData('rect', { x: 0, y: 0, width: 10, height: 4, rx: 5, ry: 2 }),
    );
    // a string from an attribute works as a number
    expect(toPathData('rect', { x: '0', y: '0', width: '2', height: '2', rx: '0' })).toBe(
      'M0 0H2V2H0Z',
    );
  });

  it('draws a line, a polyline and a polygon, which alone closes', () => {
    expect(toPathData('line', { x1: 1, y1: 2, x2: 3, y2: 4 })).toBe('M1 2L3 4');
    expect(toPathData('polyline', { points: '1,2 3,4 5 6' })).toBe('M1 2L3 4L5 6');
    expect(toPathData('polygon', { points: '1 2 3 4 5 6' })).toBe('M1 2L3 4L5 6Z');
    expect(toPathData('polyline', { points: '' })).toBe('');
  });

  it('keeps a path as it is, bar a leading relative move, which would otherwise follow the subpath before it', () => {
    expect(toPathData('path', { d: 'M3 6h18' })).toBe('M3 6h18');
    expect(toPathData('path', { d: 'm6 6 12 12' })).toBe('M6 6l12 12');
    expect(toPathData('path', { d: 'm-1.5.5-3 2v1' })).toBe('M-1.5 .5l-3 2v1');
    expect(toPathData('path', { d: 'm19 21-7-4-7 4' })).toBe('M19 21l-7-4-7 4');
    expect(toPathData('path', { d: 'm4 4' })).toBe('M4 4');
    expect(toPathData('path', { d: 'm4 4h2' })).toBe('M4 4h2');
  });

  it('refuses a tag it cannot draw as a path, so the mask never drops an element in silence', () => {
    expect(toPathData('text', {})).toBeUndefined();
    expect(() => maskPaths([['text', {}]])).toThrow(/text/);
  });
});

describe('maskPaths', () => {
  it('joins every element of one paint into one path, one subpath each', () => {
    const paths = maskPaths([
      ['path', { d: 'M18 6 6 18' }],
      ['path', { d: 'm6 6 12 12' }],
      ['circle', { cx: 9, cy: 9, r: 2 }],
      ['rect', { x: 3, y: 5, width: 18, height: 14, rx: 2 }],
      ['line', { x1: 1, y1: 2, x2: 3, y2: 4 }],
    ]);
    expect(paths).toHaveLength(1);
    expect(paths[0]?.attributes).toEqual({});
    expect(paths[0]?.d).toBe(
      'M18 6 6 18M6 6l12 12' +
        'M11 9A2 2 0 0 1 9 11A2 2 0 0 1 7 9A2 2 0 0 1 9 7A2 2 0 0 1 11 9Z' +
        'M5 5H19A2 2 0 0 1 21 7V17A2 2 0 0 1 19 19H5A2 2 0 0 1 3 17V7A2 2 0 0 1 5 5Z' +
        'M1 2L3 4',
    );
  });

  it('keeps elements that paint differently apart, in order of first appearance, and merges those that paint alike', () => {
    const paths = maskPaths([
      ['rect', { x: 4, y: 4, width: 16, height: 16, rx: 2, 'stroke-dasharray': '2.5 2.5' }],
      ['path', { d: 'M8.5 12l2.5 2.5' }],
      ['path', { d: 'M1 1h1', fill: 'currentColor' }],
      ['path', { d: 'M9 9h1' }],
      ['path', { d: 'M2 2h1', fill: 'currentColor' }],
    ]);
    expect(paths.map((p) => p.attributes)).toEqual([
      { 'stroke-dasharray': '2.5 2.5' },
      {},
      { fill: 'currentColor' },
    ]);
    expect(paths[1]?.d).toBe('M8.5 12l2.5 2.5M9 9h1');
    expect(paths[2]?.d).toBe('M1 1h1M2 2h1');
  });
});

describe('iconMaskPaths', () => {
  it('draws every registered icon', () => {
    for (const name of ICON_NAMES) {
      const paths = iconMaskPaths(iconEntry(name));
      expect(paths.length, name).toBeGreaterThan(0);
      for (const path of paths) expect(path.d, name).not.toBe('');
    }
  });
});
