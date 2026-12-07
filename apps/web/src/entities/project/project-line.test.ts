import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { collectionIcon, projectLine } from './project-line.ts';

const BANNER = 'prj_banner' as const;
const projects = [{ id: BANNER, name: 'Banner' }];

describe('the line that names a frame’s project', () => {
  it('reads the name from the projects list', () => {
    expect(projectLine(projects, BANNER)).toBe(w().web.entities.project.line('Banner'));
  });

  it('says nothing while the list has not answered or the project is not in it', () => {
    expect(projectLine(undefined, BANNER)).toBeUndefined();
    expect(projectLine(projects, 'prj_gone')).toBeUndefined();
  });
});

describe('the icon of a collection', () => {
  const pinned = { pinnedAt: '2026-10-18T10:00:00.000Z' };

  it('is the open folder for the open one, pinned or not, the starred folder for a pinned one, the plain folder for the rest', () => {
    expect(collectionIcon({}, true)).toBe('folder-open');
    expect(collectionIcon(pinned, true)).toBe('folder-open');
    expect(collectionIcon(pinned, false)).toBe('collection-pinned');
    expect(collectionIcon({}, false)).toBe('project');
  });

  it('keeps the lost folder’s own icon over the others', () => {
    expect(collectionIcon({ ...pinned, folderMissing: true }, true)).toBe('project-lost');
  });
});
