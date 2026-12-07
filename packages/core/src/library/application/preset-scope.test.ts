import { describe, expect, it } from 'vitest';

import { codeOf, OTHER_PROJECT, PROJECT, setup } from '../../testing/library-world.ts';

describe('presets by project', () => {
  it('lists a project’s own styles first, then the global ones; without a project only the global ones', () => {
    const { savePreset, listPresets } = setup();
    savePreset({ kind: 'style', text: 'global ink' });
    const own = savePreset({ kind: 'style', projectId: PROJECT, text: 'project watercolor' });
    savePreset({ kind: 'style', projectId: OTHER_PROJECT, text: 'other noir' });
    savePreset({ kind: 'prompt', projectId: PROJECT, text: 'a prompt of the project' });

    expect(own.preset).toMatchObject({
      kind: 'style',
      projectId: PROJECT,
      name: 'project watercolor',
    });
    expect(listPresets({ kind: 'style', projectId: PROJECT }).map((p) => p.text)).toEqual([
      'project watercolor',
      'global ink',
    ]);
    expect(listPresets({ kind: 'style' }).map((p) => p.text)).toEqual(['global ink']);
    expect(listPresets({ kind: 'negative', projectId: PROJECT })).toHaveLength(3);
  });

  it('keeps one copy of a text per kind and place: the same text may be global and a project’s', () => {
    const { savePreset } = setup();
    const global = savePreset({ kind: 'style', text: 'Ink wash' });
    const mine = savePreset({ kind: 'style', projectId: PROJECT, text: 'ink  WASH' });
    const again = savePreset({ kind: 'style', projectId: PROJECT, text: 'Ink wash' });
    const other = savePreset({ kind: 'style', projectId: OTHER_PROJECT, text: 'ink wash' });

    expect([global.duplicate, mine.duplicate, again.duplicate, other.duplicate]).toEqual([
      false,
      false,
      true,
      false,
    ]);
    expect(again.preset.id).toBe(mine.preset.id);
  });

  it('refuses an unknown project and saves nothing', () => {
    const { savePreset, listPresets, bus } = setup();

    expect(
      codeOf(() => savePreset({ kind: 'style', projectId: 'prj_zzzzzzzzzz', text: 'x' })),
    ).toBe('NOT_FOUND');
    expect(listPresets({ kind: 'style', projectId: 'prj_zzzzzzzzzz' })).toEqual([]);
    expect(bus.events).toEqual([]);
  });

  it('counts an index and an update’s duplicate in the text’s own place', () => {
    const { savePreset, updatePreset, listPresets } = setup();
    savePreset({ kind: 'style', text: 'global' });
    const a = savePreset({ kind: 'style', projectId: PROJECT, text: 'a' }).preset;
    savePreset({ kind: 'style', projectId: PROJECT, text: 'b' });
    const c = savePreset({ kind: 'style', projectId: PROJECT, text: 'c', index: 0 }).preset;

    expect(listPresets({ kind: 'style', projectId: PROJECT }).map((p) => p.text)).toEqual([
      'c',
      'a',
      'b',
      'global',
    ]);
    // the global text is not a duplicate inside the project; the project’s own is
    expect(updatePreset({ id: a.id, text: 'global' }).text).toBe('global');
    expect(codeOf(() => updatePreset({ id: c.id, text: 'b' }))).toBe('CONFLICT');
  });

  it('reorders the list a project sees, the global ones in it too', () => {
    const { savePreset, reorderPresets } = setup();
    const g = savePreset({ kind: 'style', text: 'g' }).preset;
    const a = savePreset({ kind: 'style', projectId: PROJECT, text: 'a' }).preset;
    const b = savePreset({ kind: 'style', projectId: PROJECT, text: 'b' }).preset;
    const other = savePreset({ kind: 'style', projectId: OTHER_PROJECT, text: 'o' }).preset;

    const seen = reorderPresets({ kind: 'style', projectId: PROJECT, ids: [b.id, a.id] });

    expect(seen.map((p) => p.id)).toEqual([b.id, a.id, g.id]);
    expect(
      codeOf(() => reorderPresets({ kind: 'style', projectId: PROJECT, ids: [other.id] })),
    ).toBe('INVALID_INPUT');
  });

  it('gives a project’s texts to another, drops the ones it already holds, and tells every kind', () => {
    const { savePreset, listPresets, moveProjectTexts, bus } = setup();
    savePreset({ kind: 'style', projectId: OTHER_PROJECT, text: 'Ink wash' });
    savePreset({ kind: 'style', projectId: PROJECT, text: 'ink  WASH' });
    savePreset({ kind: 'prompt', projectId: PROJECT, text: 'a castle' });
    const before = bus.events.length;

    moveProjectTexts(PROJECT, OTHER_PROJECT);

    const own = (kind: 'style' | 'prompt', projectId: typeof PROJECT | typeof OTHER_PROJECT) =>
      listPresets({ kind, projectId })
        .filter((preset) => preset.projectId === projectId)
        .map((preset) => preset.text);
    expect([own('style', OTHER_PROJECT), own('prompt', OTHER_PROJECT)]).toEqual([
      ['Ink wash'],
      ['a castle'],
    ]);
    expect([own('style', PROJECT), own('prompt', PROJECT)]).toEqual([[], []]);
    expect(bus.events.slice(before).map((event) => event.data)).toEqual([
      { kind: 'prompt' },
      { kind: 'negative' },
      { kind: 'style' },
    ]);
  });
});
