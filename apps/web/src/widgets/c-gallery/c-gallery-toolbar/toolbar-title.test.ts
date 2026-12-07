import { describe, expect, it } from 'vitest';

import { w } from '../../../shared/i18n/index.ts';
import { sessionTitle, toolbarTitle } from './toolbar-title.ts';

const base = { anonymous: false, trash: false, favorites: false, projectName: 'Banner' };

describe('toolbarTitle', () => {
  it('reads «Створено» in the anonymous session, whatever else is on screen', () => {
    expect(toolbarTitle({ ...base, anonymous: true, projectName: undefined })).toBe(sessionTitle());
    expect(toolbarTitle({ ...base, anonymous: true, trash: true })).toBe(
      w().web.widgets.cGallery.toolbar.sessionTitle,
    );
  });

  it('names the trash, the favourites and the project otherwise', () => {
    expect(toolbarTitle({ ...base, trash: true })).toBe(w().web.entities.project.trash);
    expect(toolbarTitle({ ...base, favorites: true })).toBe(w().web.entities.project.favorites);
    expect(toolbarTitle(base)).toBe('Banner');
    expect(toolbarTitle({ ...base, projectName: undefined })).toBe('');
  });
});

describe('toolbarTitle in a collection', () => {
  it('reads the collection’s name, and nothing while the list loads', () => {
    expect(toolbarTitle({ ...base, inCollection: true, collectionName: 'Heroes' })).toBe('Heroes');
    expect(toolbarTitle({ ...base, inCollection: true })).toBe('');
  });
});
