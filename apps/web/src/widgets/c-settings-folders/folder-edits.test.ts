import { describe, expect, it } from 'vitest';
import { reactive, ref } from 'vue';

import { fakeFoldersStudio } from '../../testing/folders-studio.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { useFolderEdits } from './folder-edits.ts';

import type { Choice, FoldersContext } from './folders-context.ts';
import type { FolderCalls } from './folder-calls.ts';

/** The «Теки» context with the gallery `E:\out` stored and in force, and the calls that only write down what they were asked. */
function setup(configured = 'E:\\out') {
  const studio = fakeFoldersStudio();
  studio.addProject('poster');
  const ctx = {
    drafts: reactive({ gallery: configured, models: '', engine: '' }),
    refusals: reactive({ gallery: null, models: null, engine: null }),
    choice: ref<Choice | null>(null),
    configured: (key: string) => (key === 'gallery' ? configured : ''),
    inForce: (key: string) => (key === 'gallery' ? 'E:\\out' : ''),
    movingOf: () => false,
  } as unknown as FoldersContext;
  const written: string[] = [];
  const calls = {
    setPath: (_key: string, text: string) => {
      written.push(text);
      return Promise.resolve(true);
    },
    focusChoice: () => Promise.resolve(),
  } as unknown as FolderCalls;
  const mounted = mountHooks(studio.gallery.studio.client, () => useFolderEdits(ctx, calls));
  return { ctx, written, edits: mounted.api, unmount: mounted.unmount };
}

describe('useFolderEdits: the gallery choice', () => {
  it('drops the choice when the stored folder is typed back, so «Перенести» cannot name another folder', async () => {
    const { ctx, edits, written, unmount } = setup();
    ctx.drafts.gallery = 'D:\\new';
    await edits.commit('gallery');
    expect(ctx.choice.value).toEqual({ key: 'gallery', to: 'D:\\new', projects: 2 });

    ctx.drafts.gallery = 'e:/OUT/';
    await edits.commit('gallery');
    expect(ctx.choice.value).toBeNull();
    expect(ctx.drafts.gallery).toBe('E:\\out');
    expect(written).toEqual([]);
    unmount();
  });

  it('keeps the choice when the text is the folder the choice names', async () => {
    const { ctx, edits, unmount } = setup();
    ctx.drafts.gallery = 'D:\\new';
    await edits.commit('gallery');
    ctx.drafts.gallery = 'd:/new/';
    await edits.commit('gallery');
    expect(ctx.choice.value).toEqual({ key: 'gallery', to: 'D:\\new', projects: 2 });
    unmount();
  });

  it('sends nothing when the folder in force is typed again while none is stored, and shows the default again', async () => {
    const { ctx, edits, written, unmount } = setup('');
    ctx.drafts.gallery = 'e:/OUT/';
    await edits.commit('gallery');
    expect(written).toEqual([]);
    expect(ctx.drafts.gallery).toBe('');
    unmount();
  });
});
