import { describe, expect, it } from 'vitest';

import { GLYPHS } from './glyphs.ts';
import { iconMaskPaths } from './icon-paths.ts';
import { ICON_NAMES, iconEntry, pressedIcon, ratioIconName } from './registry.ts';

import type { RegisteredIconName } from './registry.ts';

const FILLED = ICON_NAMES.filter((name): name is RegisteredIconName => name.endsWith('-filled'));
const OUTLINES = ICON_NAMES.filter((name) => !name.endsWith('-filled'));

describe('icon registry', () => {
  it('resolves every name to a drawing that has something to paint, and every Material glyph it names to the table', () => {
    for (const name of ICON_NAMES) {
      const entry = iconEntry(name);
      expect(iconMaskPaths(entry).length, name).toBeGreaterThan(0);
      if (entry.kind === 'glyph') expect(GLYPHS, name).toHaveProperty(entry.name);
    }
  });

  it('draws no two meanings with one Material glyph (one icon per meaning), but a meaning and its own pressed form', () => {
    // a glyph that is only ever drawn solid (`author-verified`) is a form of its own, apart from the same glyph in outline
    const owner = new Map<string, string>();
    for (const name of OUTLINES) {
      const entry = iconEntry(name);
      if (entry.kind !== 'glyph') continue;
      const form = entry.filled === true ? `${entry.name}:solid` : entry.name;
      expect(
        owner.get(form),
        `${name} wears the glyph of ${owner.get(form) ?? ''}`,
      ).toBeUndefined();
      owner.set(form, name);
    }
  });

  it('gives every pressed form the same drawing as its outline: the glyph at FILL 1, or the filled nodes of an own drawing', () => {
    expect(FILLED.length).toBeGreaterThan(20);
    for (const on of FILLED) {
      const off = on.slice(0, -'-filled'.length) as RegisteredIconName;
      expect(ICON_NAMES, `${on} has no outline icon`).toContain(off);
      const [outline, pressed] = [iconEntry(off), iconEntry(on)];
      if (outline.kind === 'glyph') {
        expect(pressed, on).toEqual({ ...outline, filled: true });
      } else {
        expect(pressed, on).toEqual({ kind: 'own', nodes: outline.fill });
      }
      expect(pressedIcon(off), off).toBe(on);
    }
  });

  it('draws the proportion icon of any ratio from its numbers, and its solid form is what a chosen tile shows', () => {
    expect(ratioIconName('21:9')).toBe('ratio-21-9');
    for (const text of ['', 'auto', '0:1', '4:0', '1:2:3']) {
      expect(ratioIconName(text), text).toBeUndefined();
    }
    // a side over 999 falls to the nearest drawn ratio instead of nothing
    expect(ratioIconName('1021:1000')).toBe('ratio-999-978');
    expect(ratioIconName('1000:1')).toBe('ratio-999-1');
    expect(ICON_NAMES).not.toContain('ratio-21-9');
    expect(pressedIcon('ratio-21-9')).toBe('ratio-21-9-filled');
    expect(iconMaskPaths(iconEntry('ratio-21-9-filled')).length).toBeGreaterThan(0);
    expect(iconEntry('ratio-16-9-filled')).toBe(iconEntry(pressedIcon('ratio-16-9')));
  });
});
