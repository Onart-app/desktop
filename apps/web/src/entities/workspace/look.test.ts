import { WORKSPACE_COLORS, WORKSPACE_ICONS } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { arrowOf } from '../../shared/lib/index.ts';
import { ICON_NAMES, iconEntry } from '../../shared/ui/index.ts';
import { lookMove } from './look-keys.ts';
import { placeRights, placeRowView } from './look-place.ts';
import { searchWorkspaceIcons, workspaceIconName } from './look.ts';

import type { RegisteredIconName } from '../../shared/ui/index.ts';

/** What a registry name draws, by identity: the Material glyph's name, or the nodes of our own drawing. */
const drawingOf = (name: RegisteredIconName): unknown => {
  const entry = iconEntry(name);
  return entry.kind === 'glyph' ? entry.name : entry.nodes;
};

describe('the workspace look', () => {
  it('draws every icon name of the contract with an entry of the registry, and the default one for none', () => {
    for (const name of WORKSPACE_ICONS) {
      expect(ICON_NAMES, name).toContain(workspaceIconName(name));
    }
    expect(workspaceIconName(null)).toBe('workspace-shapes');
  });

  it('holds every base drawing of the registry once, library glyph or our own, filled forms apart: a new drawing needs a name in the contract', () => {
    const drawn = WORKSPACE_ICONS.map((name) => drawingOf(workspaceIconName(name)));
    expect(new Set(drawn).size, 'a drawing under two names').toBe(drawn.length);
    const missing = ICON_NAMES.filter((name) => {
      // a toggle's filled drawing belongs to its outline icon, which must exist in the registry, not to the contract's list
      if (name.endsWith('-filled')) {
        expect(ICON_NAMES, `${name} has no outline icon`).toContain(
          name.slice(0, -'-filled'.length),
        );
        return false;
      }
      const drawing = drawingOf(name);
      return !drawn.includes(drawing);
    });
    expect(missing, 'registry drawings no contract icon draws').toEqual([]);
  });

  it('moves the focus by the arrows between the name, the colour row and the icon grid, and stops at the ends', () => {
    const counts = {
      colors: WORKSPACE_COLORS.length,
      icons: WORKSPACE_ICONS.length,
      remove: false,
      place: 0,
    };

    expect(lookMove('right', { zone: 'colors', index: 0 }, counts)).toEqual({
      zone: 'colors',
      index: 1,
    });
    expect(lookMove('left', { zone: 'colors', index: 0 }, counts)).toBeNull();
    // a row ends at its tenth cell: → never lands on the next row
    expect(lookMove('right', { zone: 'colors', index: 9 }, counts)).toBeNull();
    expect(lookMove('right', { zone: 'icons', index: 9 }, counts)).toBeNull();
    expect(lookMove('left', { zone: 'icons', index: 10 }, counts)).toBeNull();
    // the name, the colour row and back
    expect(lookMove('up', { zone: 'colors', index: 3 }, counts)).toEqual({
      zone: 'name',
      index: 0,
    });
    expect(lookMove('down', { zone: 'name', index: 0 }, counts)).toEqual({
      zone: 'colors',
      index: 0,
    });
    expect(lookMove('left', { zone: 'name', index: 0 }, counts)).toBeNull();
    // the colours are one row, then the icon search, then the icons
    expect(lookMove('down', { zone: 'colors', index: 6 }, counts)).toEqual({
      zone: 'search',
      index: 0,
    });
    expect(lookMove('down', { zone: 'search', index: 0 }, counts)).toEqual({
      zone: 'icons',
      index: 0,
    });
    expect(lookMove('up', { zone: 'search', index: 0 }, counts)).toEqual({
      zone: 'colors',
      index: 0,
    });
    expect(lookMove('left', { zone: 'search', index: 0 }, counts)).toBeNull();
    expect(lookMove('up', { zone: 'icons', index: 2 }, counts)).toEqual({
      zone: 'search',
      index: 0,
    });
    // a search that found none: ↓ passes the empty grid, ↑ from the rows below comes back to it
    const none = { ...counts, icons: 0, place: 1 };
    expect(lookMove('down', { zone: 'search', index: 0 }, none)).toEqual({
      zone: 'place',
      index: 0,
    });
    expect(lookMove('up', { zone: 'place', index: 0 }, none)).toEqual({
      zone: 'search',
      index: 0,
    });
    expect(lookMove('down', { zone: 'icons', index: 5 }, counts)).toEqual({
      zone: 'icons',
      index: 15,
    });
    expect(lookMove('down', { zone: 'icons', index: counts.icons - 1 }, counts)).toBeNull();
    // with the delete row drawn, ↓ from the icons' last row ends on it and ↑ comes back
    const withRemove = { ...counts, remove: true };
    expect(lookMove('down', { zone: 'icons', index: counts.icons - 1 }, withRemove)).toEqual({
      zone: 'remove',
      index: 0,
    });
    expect(lookMove('up', { zone: 'remove', index: 0 }, withRemove)).toEqual({
      zone: 'icons',
      index: counts.icons - 1,
    });
    expect(lookMove(arrowOf({ key: 'Enter' }), { zone: 'icons', index: 1 }, counts)).toBeNull();
  });

  it('narrows the icons by every word of the search, over the word and the name of an icon, and keeps all for a blank one', () => {
    expect(searchWorkspaceIcons('  ', WORKSPACE_ICONS)).toBe(WORKSPACE_ICONS);
    const { icons } = w().web.entities.workspace.look;
    expect(searchWorkspaceIcons(icons.folder.toUpperCase(), WORKSPACE_ICONS)).toContain('folder');
    // the name's dashes read as spaces; the word of another language does not match
    expect(searchWorkspaceIcons('folder open', WORKSPACE_ICONS)).toEqual(['folder-open']);
    const [head = '', , tail = ''] = icons['folder-plus'].split(' ');
    expect(searchWorkspaceIcons(`${head} ${tail.slice(0, 4)}`, WORKSPACE_ICONS)).toEqual([
      'folder-plus',
    ]);
    expect(searchWorkspaceIcons('qqq zzz', WORKSPACE_ICONS)).toEqual([]);
  });

  it('walks the «Місце» row between the last icon row and the delete row, its buttons side by side', () => {
    const counts = {
      colors: WORKSPACE_COLORS.length,
      icons: WORKSPACE_ICONS.length,
      remove: true,
      place: 2,
    };
    const last = counts.icons - 1;

    expect(lookMove('down', { zone: 'icons', index: last }, counts)).toEqual({
      zone: 'place',
      index: 0,
    });
    expect(lookMove('right', { zone: 'place', index: 0 }, counts)).toEqual({
      zone: 'place',
      index: 1,
    });
    expect(lookMove('right', { zone: 'place', index: 1 }, counts)).toBeNull();
    expect(lookMove('up', { zone: 'place', index: 1 }, counts)).toEqual({
      zone: 'icons',
      index: last,
    });
    expect(lookMove('down', { zone: 'place', index: 0 }, counts)).toEqual({
      zone: 'remove',
      index: 0,
    });
    expect(lookMove('up', { zone: 'remove', index: 0 }, counts)).toEqual({
      zone: 'place',
      index: 0,
    });
  });

  it('draws the «Місце» row by the device: the dialog on the shell, the reset alone in a plain tab, no row on another device', () => {
    const place = 'E:/Fern/site/assets/some-long-folder/projects';
    const shell = placeRowView(place, placeRights(true, true), false);
    const tab = placeRowView(place, placeRights(true, false), true);

    expect(shell).toMatchObject({ dialog: true, resetShown: false, buttons: 1 });
    expect(shell?.path).not.toBe(place);
    expect(shell?.tip).toContain(place);
    expect(tab).toMatchObject({ dialog: false, resetShown: true, resetIndex: 0, buttons: 1 });
    expect(placeRowView(place, placeRights(false, false), true)).toBeNull();
  });
});
