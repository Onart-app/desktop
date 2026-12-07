import { AppError, BUILTIN_NEGATIVES } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { codeOf, setup as setupLibrary, VALUES } from '../../testing/library-world.ts';

import type { ProfileValues } from '@onart/contracts';

const setup = () => setupLibrary((id) => id === 'qwen-image-2.1' || id === 'stub');

describe('profiles', () => {
  it('saves a profile per model, lists them oldest first and filters by model', () => {
    const { saveProfile, listProfiles, bus } = setup();
    const a = saveProfile({ model: 'qwen-image-2.1', name: 'Portrait', values: VALUES });
    const b = saveProfile({ model: 'stub', name: 'Portrait', values: VALUES });
    saveProfile({
      model: 'qwen-image-2.1',
      name: 'Landscape',
      values: { ...VALUES, longSide: 2048 },
    });

    expect(a).toMatchObject({ id: 'prf_0000000001', model: 'qwen-image-2.1', name: 'Portrait' });
    expect(a.createdAt).toBe('2026-10-17T12:00:00.000Z');
    expect(listProfiles({}).map((p) => p.name)).toEqual(['Portrait', 'Portrait', 'Landscape']);
    expect(listProfiles({ model: 'stub' })).toEqual([b]);
    expect(listProfiles({ model: 'nobody' })).toEqual([]);
    expect(bus.events.map((e) => [e.type, e.data])).toEqual([
      ['library.changed', { kind: 'profiles' }],
      ['library.changed', { kind: 'profiles' }],
      ['library.changed', { kind: 'profiles' }],
    ]);
  });

  it('refuses an unknown model and a name the model has, ignoring letter case', () => {
    const { saveProfile, bus } = setup();
    saveProfile({ model: 'stub', name: 'Mine', values: VALUES });
    const events = bus.events.length;
    expect(codeOf(() => saveProfile({ model: 'nobody', name: 'x', values: VALUES }))).toBe(
      'NOT_FOUND',
    );
    expect(codeOf(() => saveProfile({ model: 'stub', name: ' mINE ', values: VALUES }))).toBe(
      'CONFLICT',
    );
    expect(bus.events).toHaveLength(events);
  });

  it('renames, keeps its own name free for a case change, and refuses another profile’s name', () => {
    const { saveProfile, renameProfile, listProfiles, bus } = setup();
    const a = saveProfile({ model: 'stub', name: 'One', values: VALUES });
    saveProfile({ model: 'stub', name: 'Two', values: VALUES });
    saveProfile({ model: 'qwen-image-2.1', name: 'Three', values: VALUES });

    expect(renameProfile({ id: a.id, name: 'ONE' }).name).toBe('ONE');
    expect(renameProfile({ id: a.id, name: 'Three' }).name).toBe('Three');
    expect(codeOf(() => renameProfile({ id: a.id, name: 'two' }))).toBe('CONFLICT');
    expect(codeOf(() => renameProfile({ id: 'prf_zzzzzzzzzz', name: 'x' }))).toBe('NOT_FOUND');
    expect(listProfiles({ model: 'stub' }).map((p) => p.name)).toEqual(['Three', 'Two']);
    expect(bus.events.at(-1)?.data).toEqual({ kind: 'profiles' });
  });

  it('updates the values of a profile in place: same id, name and date, one event', () => {
    const { saveProfile, updateProfile, listProfiles, bus } = setup();
    const a = saveProfile({ model: 'stub', name: 'One', values: VALUES });
    const events = bus.events.length;
    const values: ProfileValues = { ...VALUES, steps: 40, count: 3 };

    expect(updateProfile({ id: a.id, values })).toEqual({ ...a, values });
    expect(listProfiles({})).toEqual([{ ...a, values }]);
    expect(bus.events).toHaveLength(events + 1);
    expect(bus.events.at(-1)?.data).toEqual({ kind: 'profiles' });
  });

  it('says NOT_FOUND when it updates an unknown profile and announces nothing', () => {
    const { updateProfile, bus } = setup();
    expect(codeOf(() => updateProfile({ id: 'prf_zzzzzzzzzz', values: VALUES }))).toBe('NOT_FOUND');
    expect(bus.events).toHaveLength(0);
  });

  it('deletes a profile and says NOT_FOUND the second time', () => {
    const { saveProfile, deleteProfile, listProfiles, bus } = setup();
    const a = saveProfile({ model: 'stub', name: 'One', values: VALUES });
    expect(deleteProfile({ id: a.id })).toEqual({ id: a.id });
    expect(listProfiles({})).toEqual([]);
    expect(codeOf(() => deleteProfile({ id: a.id }))).toBe('NOT_FOUND');
    expect(bus.events).toHaveLength(2);
  });
});

describe('presets', () => {
  it('lists the seeded negatives in order and an empty prompt shelf', () => {
    const { listPresets } = setup();
    expect(listPresets({ kind: 'negative' }).map((p) => p.name)).toEqual([
      'General',
      'People',
      'Landscape',
    ]);
    expect(listPresets({ kind: 'prompt' })).toEqual([]);
  });

  it('saves a prompt with an automatic name after the last one, trimmed, and announces its kind', () => {
    const { savePreset, listPresets, bus } = setup();
    const first = savePreset({ kind: 'prompt', text: '  a red fox in the snow \n' });
    const second = savePreset({ kind: 'prompt', text: 'portrait of a woman', name: 'Woman' });
    const negative = savePreset({ kind: 'negative', text: 'extra fingers' });

    expect(first).toEqual({
      duplicate: false,
      preset: {
        id: 'pre_0000000001',
        kind: 'prompt',
        name: 'red fox snow',
        text: 'a red fox in the snow',
        builtin: false,
      },
    });
    expect(second.preset.name).toBe('Woman');
    expect(listPresets({ kind: 'prompt' }).map((p) => p.id)).toEqual([
      first.preset.id,
      second.preset.id,
    ]);
    expect(listPresets({ kind: 'negative' }).at(-1)).toEqual(negative.preset);
    expect(bus.events.map((e) => e.data)).toEqual([
      { kind: 'prompt' },
      { kind: 'prompt' },
      { kind: 'negative' },
    ]);
  });

  it('does not add a text twice (case and whitespace ignored): the existing one comes back', () => {
    const { savePreset, listPresets, bus } = setup();
    const saved = savePreset({ kind: 'prompt', text: 'A red fox' });
    const events = bus.events.length;

    const again = savePreset({ kind: 'prompt', text: '  a  RED\nfox ', name: 'Other' });
    expect(again).toEqual({ preset: saved.preset, duplicate: true });
    expect(listPresets({ kind: 'prompt' })).toHaveLength(1);
    expect(bus.events).toHaveLength(events);

    // The same text as a built-in negative counts too; the same text in the other kind does not.
    const builtin = savePreset({ kind: 'negative', text: 'Blurry,  low quality' });
    expect(builtin.duplicate).toBe(true);
    expect(builtin.preset.id).toBe('pre_nb00000001');
    expect(savePreset({ kind: 'negative', text: 'A red fox' }).duplicate).toBe(false);
  });

  it('names a text with no word by kind', () => {
    const { savePreset } = setup();
    expect(savePreset({ kind: 'prompt', text: '!!!' }).preset.name).toBe('Prompt');
    expect(savePreset({ kind: 'negative', text: '???' }).preset.name).toBe('Negative');
  });

  it('renames a preset, a built-in one too, and says NOT_FOUND for an unknown id', () => {
    const { savePreset, renamePreset, listPresets, bus } = setup();
    const mine = savePreset({ kind: 'prompt', text: 'fox' }).preset;
    expect(renamePreset({ id: mine.id, name: 'Fox' })).toEqual({ ...mine, name: 'Fox' });
    expect(renamePreset({ id: 'pre_nb00000002', name: 'Body' }).name).toBe('Body');
    expect(listPresets({ kind: 'negative' })[1]?.name).toBe('Body');
    expect(codeOf(() => renamePreset({ id: 'pre_zzzzzzzzzz', name: 'x' }))).toBe('NOT_FOUND');
    expect(bus.events.map((e) => e.data)).toEqual([
      { kind: 'prompt' },
      { kind: 'prompt' },
      { kind: 'negative' },
    ]);
  });

  it('updates the text of a preset, keeps its name and place, and announces the kind', () => {
    const { savePreset, updatePreset, listPresets, bus } = setup();
    const first = savePreset({ kind: 'prompt', text: 'fox', name: 'Fox' }).preset;
    const second = savePreset({ kind: 'prompt', text: 'owl' }).preset;
    const updated = updatePreset({ id: first.id, text: '  a red fox, forest \n' });
    expect(updated).toEqual({ ...first, text: 'a red fox, forest' });
    expect(listPresets({ kind: 'prompt' })).toEqual([updated, second]);
    expect(bus.events.map((e) => e.data)).toEqual([
      { kind: 'prompt' },
      { kind: 'prompt' },
      { kind: 'prompt' },
    ]);
  });

  it('lets a preset take its own text in another spelling', () => {
    const { savePreset, updatePreset } = setup();
    const mine = savePreset({ kind: 'negative', text: 'foggy sky' }).preset;
    expect(updatePreset({ id: mine.id, text: 'Foggy   SKY' }).text).toBe('Foggy   SKY');
  });

  it('refuses to change a built-in negative: CONFLICT builtin, its text kept and nothing announced', () => {
    const { updatePreset, listPresets, bus } = setup();
    const before = listPresets({ kind: 'negative' })[0];
    const events = bus.events.length;
    let caught: unknown;
    try {
      updatePreset({ id: 'pre_nb00000001', text: 'six fingers' });
    } catch (error) {
      caught = error;
    }
    expect((caught as AppError).code).toBe('CONFLICT');
    expect((caught as AppError).details).toEqual({ reason: 'builtin', id: 'pre_nb00000001' });
    expect(listPresets({ kind: 'negative' })[0]).toEqual(before);
    expect(bus.events).toHaveLength(events);
  });

  it('refuses a text another preset of the kind holds, naming it, and publishes nothing', () => {
    const { savePreset, updatePreset, listPresets, bus } = setup();
    const mine = savePreset({ kind: 'negative', text: 'fog' }).preset;
    const before = bus.events.length;
    let caught: unknown;
    try {
      updatePreset({ id: mine.id, text: '  BAD   anatomy ' });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(AppError);
    expect((caught as AppError).code).toBe('CONFLICT');
    expect((caught as AppError).details).toEqual({ reason: 'duplicate', id: 'pre_nb00000002' });
    expect(listPresets({ kind: 'negative' }).find((p) => p.id === mine.id)?.text).toBe('fog');
    expect(bus.events).toHaveLength(before);
  });

  it('keeps the kinds apart and says NOT_FOUND for an unknown id', () => {
    const { savePreset, updatePreset } = setup();
    const prompt = savePreset({ kind: 'prompt', text: 'fox' }).preset;
    expect(updatePreset({ id: prompt.id, text: 'bad anatomy' }).text).toBe('bad anatomy');
    expect(codeOf(() => updatePreset({ id: 'pre_zzzzzzzzzz', text: 'x' }))).toBe('NOT_FOUND');
  });

  it('deletes a preset of the user’s own for good and says NOT_FOUND the second time', () => {
    const { deletePreset, listPresets, savePreset } = setup();
    const mine = savePreset({ kind: 'negative', text: 'foggy sky' }).preset;
    expect(deletePreset({ id: mine.id })).toEqual({ id: mine.id });
    expect(listPresets({ kind: 'negative' }).map((p) => p.id)).toEqual([
      'pre_nb00000001',
      'pre_nb00000002',
      'pre_nb00000003',
    ]);
    expect(codeOf(() => deletePreset({ id: mine.id }))).toBe('NOT_FOUND');
  });

  it('brings the built-in negatives back as shipped: a deleted one at its place, a renamed one reset, the user’s own kept', () => {
    const { deletePreset, renamePreset, savePreset, listPresets, restoreBuiltin, bus } = setup();
    const mine = savePreset({ kind: 'negative', text: 'foggy sky' }).preset;
    deletePreset({ id: 'pre_nb00000002' });
    renamePreset({ id: 'pre_nb00000001', name: 'Other' });
    renamePreset({ id: 'pre_nb00000003', name: 'Thing' });
    const before = bus.events.length;

    const { restored } = restoreBuiltin();

    expect(restored).toHaveLength(BUILTIN_NEGATIVES.length);
    const list = listPresets({ kind: 'negative' });
    expect(list.slice(0, BUILTIN_NEGATIVES.length).map((p) => [p.id, p.name, p.text])).toEqual(
      BUILTIN_NEGATIVES.map((n) => [n.id, n.name, n.text]),
    );
    expect(list.at(-1)).toEqual(mine);
    expect(bus.events.slice(before).map((e) => e.data)).toEqual([{ kind: 'negative' }]);

    // nothing to bring back: nothing written, nothing announced
    expect(restoreBuiltin()).toEqual({ restored: [] });
    expect(bus.events).toHaveLength(before + 1);
  });

  it('saves at an index in one step: the undo of a delete lands where the chip was', () => {
    const { savePreset, deletePreset, listPresets, bus } = setup();
    const a = savePreset({ kind: 'prompt', text: 'a' }).preset;
    const b = savePreset({ kind: 'prompt', text: 'b' }).preset;
    const c = savePreset({ kind: 'prompt', text: 'c' }).preset;
    deletePreset({ id: b.id });
    const events = bus.events.length;

    const back = savePreset({ kind: 'prompt', text: 'b', name: b.name, index: 1 });

    expect(back.duplicate).toBe(false);
    expect(listPresets({ kind: 'prompt' }).map((p) => p.text)).toEqual(['a', 'b', 'c']);
    expect(listPresets({ kind: 'prompt' })[1]?.id).toBe(back.preset.id);
    expect(bus.events).toHaveLength(events + 1);
    // an index past the end is the end; the index of a text already held changes nothing
    expect(savePreset({ kind: 'prompt', text: 'd', index: 99 }).preset.id).toBe(
      listPresets({ kind: 'prompt' }).at(-1)?.id,
    );
    expect(savePreset({ kind: 'prompt', text: 'a', index: 2 }).preset.id).toBe(a.id);
    expect(listPresets({ kind: 'prompt' }).map((p) => p.text)).toEqual(['a', 'b', 'c', 'd']);
    expect(c.text).toBe('c');
  });

  it('reorders: the given ids first, the others after them in their old order', () => {
    const { reorderPresets, savePreset, listPresets, bus } = setup();
    const mine = savePreset({ kind: 'negative', text: 'extra fingers' }).preset;
    const events = bus.events.length;

    const all = reorderPresets({ kind: 'negative', ids: [mine.id, 'pre_nb00000003'] });
    expect(all.map((p) => p.id)).toEqual([
      mine.id,
      'pre_nb00000003',
      'pre_nb00000001',
      'pre_nb00000002',
    ]);
    expect(listPresets({ kind: 'negative' })).toEqual(all);
    expect(bus.events).toHaveLength(events + 1);
    expect(bus.events.at(-1)?.data).toEqual({ kind: 'negative' });
  });

  it('refuses a reorder with a repeated id, an unknown one, or one of the other kind', () => {
    const { reorderPresets, savePreset, listPresets, bus } = setup();
    const prompt = savePreset({ kind: 'prompt', text: 'fox' }).preset;
    const before = listPresets({ kind: 'negative' });
    const events = bus.events.length;

    for (const ids of [
      ['pre_nb00000001', 'pre_nb00000001'],
      ['pre_zzzzzzzzzz'],
      [prompt.id],
    ] as const) {
      expect(codeOf(() => reorderPresets({ kind: 'negative', ids: [...ids] }))).toBe(
        'INVALID_INPUT',
      );
    }
    expect(listPresets({ kind: 'negative' })).toEqual(before);
    expect(bus.events).toHaveLength(events);
  });
});
