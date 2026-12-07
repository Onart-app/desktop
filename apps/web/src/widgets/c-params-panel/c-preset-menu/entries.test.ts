import { describe, expect, it } from 'vitest';

import { w } from '../../../shared/i18n/index.ts';
import { preset } from '../../../testing/params-studio.ts';
import { itemIdOf, presetMenuEntries, wordOf } from './entries.ts';

import type { PresetMenuState } from './entries.ts';
import type { TriggerFolder } from '../../../features/compose/index.ts';

const presets = () => w().web.widgets.cParamsPanel.presets;
/** The words of the rows the menu has by kind: the save row of the prompt, of the negative, of the style. */
const savePrompt = (): string => presets().save(presets().noun.prompt);
const saveNegative = (): string => presets().save(presets().noun.negative);
const saveStyle = (): string => presets().save(presets().noun.style);
/** The rows of a saved item's own view: insert, replace, rename, delete (a style has «Обрати стиль» above them). */
const itemActions = (): string[] => [
  presets().insertInto(presets().noun.prompt),
  presets().replaceNoun(presets().noun.prompt),
  '—',
  presets().rename,
  '—',
  w().common.delete,
];

/** The rows of a menu as `label` / `sep`, in order. */
const shape = (state: PresetMenuState): string[] =>
  presetMenuEntries(state).map((entry) =>
    typeof entry === 'string' ? '—' : 'label' in entry ? entry.label : '',
  );

const BRAND: TriggerFolder = { name: 'brand.safetensors', label: 'brand', words: ['brndstyle'] };
const OWN = preset(1, 'prompt', 'Minimal', 'minimal');
const BUILTIN = { ...preset(2, 'negative', 'General', 'noise'), builtin: true };

const STYLE = preset(6, 'style', 'Watercolour', 'watercolour');

const state = (over: Partial<PresetMenuState> = {}): PresetMenuState => ({
  host: 'prompt',
  inProject: false,
  view: { kind: 'root' },
  presets: [OWN],
  styles: [STYLE],
  folders: [],
  fieldText: '',
  inSession: false,
  renamingId: null,
  pulsingId: null,
  builtinChanged: false,
  ...over,
});

describe('presetMenuEntries', () => {
  it('disables the save row over a text that is saved already, in that place only', () => {
    const save = (over: Partial<PresetMenuState>) =>
      presetMenuEntries(state(over)).find(
        (entry) => typeof entry !== 'string' && 'value' in entry && entry.value === 'save',
      );
    expect(save({ fieldText: 'minimal' })).toMatchObject({ disabled: true });
    expect(save({ fieldText: '  Minimal ' })).toMatchObject({ disabled: true });
    expect(save({ fieldText: 'other' })).toMatchObject({ disabled: false });
    // the same text saved in a project is another place's: the global row is free
    const own = { ...OWN, projectId: 'prj_0000000001' as const };
    expect(save({ fieldText: 'minimal', presets: [own] })).toMatchObject({ disabled: false });
  });

  it('lists save, the styles and the LoRA folders, then the saved texts, a divider between the groups', () => {
    expect(shape(state({ folders: [BRAND] }))).toEqual([
      savePrompt(),
      '—',
      presets().styles,
      'brand',
      '—',
      'Minimal',
    ]);
    expect(shape(state())).toEqual([savePrompt(), '—', presets().styles, '—', 'Minimal']);
    // the negative's bookmark has no styles
    expect(shape(state({ host: 'negative' }))).toEqual([saveNegative(), '—', 'Minimal']);
  });

  it('offers to save into the project, and lists the project’s texts first with a divider before the global ones', () => {
    const mine = {
      ...preset(5, 'prompt', 'Series', 'series'),
      projectId: 'prj_0000000001' as const,
    };
    const rows = shape(state({ inProject: true, presets: [mine, OWN] }));
    expect(rows).toEqual([
      savePrompt(),
      presets().saveInProject(presets().noun.prompt),
      '—',
      presets().styles,
      '—',
      'Series',
      '—',
      'Minimal',
    ]);
    expect(presetMenuEntries(state({ inProject: true }))[1]).toMatchObject({
      value: 'save-project',
      keep: true,
      disabled: true,
    });
  });

  it('holds the styles in a folder: a style saves from the prompt, has no Ctrl+S, and a press chooses it', () => {
    const entries = presetMenuEntries(state({ fieldText: 'cat' }));
    const folder = entries.find(
      (one) => typeof one !== 'string' && 'value' in one && one.value === 'styles',
    );
    const rows = typeof folder === 'object' && 'children' in folder ? (folder.children ?? []) : [];
    expect(
      rows.map((one) => (typeof one === 'string' ? '—' : 'label' in one ? one.label : '')),
    ).toEqual([saveStyle(), '—', 'Watercolour']);
    expect(rows[0]).toMatchObject({ value: 'save-style', keep: true });
    expect(rows[0]).not.toHaveProperty('kbd');
    expect(rows.at(-1)).toMatchObject({ icon: 'prompt-style', hint: 'watercolour' });
    expect(shape(state({ view: { kind: 'item', id: STYLE.id } }))).toEqual([
      'Watercolour',
      '—',
      presets().chooseStyle,
      ...itemActions(),
    ]);
    expect(shape(state({ view: { kind: 'item', id: STYLE.id }, fieldText: 'cat' }))).toContain(
      presets().saveHere,
    );
  });

  it('disables the save row over an empty field, with the Ctrl+S keycaps', () => {
    const [save] = presetMenuEntries(state());
    expect(save).toMatchObject({ value: 'save', disabled: true, keep: true });
    expect(save).toHaveProperty('kbd');
    const [filled] = presetMenuEntries(state({ fieldText: 'кіт' }));
    expect(filled).toMatchObject({ disabled: false });
  });

  it('is the save row alone when nothing is saved (no helper line), and negative for the negative kind', () => {
    expect(shape(state({ presets: [] }))).toEqual([savePrompt(), '—', presets().styles, '—']);
    expect(shape(state({ host: 'negative', presets: [] }))[0]).toBe(saveNegative());
  });

  it('gives a saved row its text as the tooltip, its actions, and marks the row being renamed or flashing', () => {
    const entries = presetMenuEntries(state({ renamingId: OWN.id, pulsingId: OWN.id }));
    expect(entries.at(-1)).toMatchObject({
      value: 'item:pre_0000000001',
      hint: 'minimal',
      icon: 'prompt-insert',
      more: true,
      editing: true,
      pulse: true,
    });
  });

  it('holds a LoRA’s trigger words in a folder, cut at a word with the whole phrase as the tooltip', () => {
    const long = 'a very long trigger phrase that goes on and on without end';
    const folder: TriggerFolder = { ...BRAND, words: ['brndstyle', long] };
    const entry = presetMenuEntries(state({ folders: [folder] })).find(
      (one) => typeof one !== 'string' && 'value' in one && one.value === 'lora:brand.safetensors',
    );
    const rows = typeof entry === 'object' && 'children' in entry ? (entry.children ?? []) : [];
    expect(rows[0]).toMatchObject({ value: 'word:0:brand.safetensors', label: 'brndstyle' });
    expect(rows[1]).toMatchObject({ value: 'word:1:brand.safetensors', hint: long });
  });

  it('ends the negative list with «Повернути вбудовані» only while a built-in one is changed or gone', () => {
    const last = (over: Partial<PresetMenuState>) => shape(state(over)).slice(-2);
    expect(last({ host: 'negative', presets: [BUILTIN], builtinChanged: true })).toEqual([
      '—',
      presets().restore,
    ]);
    expect(last({ host: 'negative', presets: [BUILTIN] })).not.toContain(presets().restore);
    expect(last({ host: 'prompt', builtinChanged: true })).not.toContain(presets().restore);
  });

  it('falls back to the list when the item of the view is gone', () => {
    expect(shape(state({ view: { kind: 'item', id: 'pre_gone' } }))[0]).toBe(savePrompt());
    expect(shape(state({ view: { kind: 'item', id: BUILTIN.id }, presets: [OWN] }))[0]).toBe(
      savePrompt(),
    );
  });

  it('lists the item’s actions under a back row; «Зберегти» only for a new text', () => {
    const own = state({ view: { kind: 'item', id: OWN.id } });
    expect(shape(own)).toEqual(['Minimal', '—', ...itemActions()]);
    expect(shape({ ...own, fieldText: 'snow' })).toContain(presets().saveHere);
    expect(shape({ ...own, fieldText: 'minimal' })).not.toContain(presets().saveHere);
    expect(shape({ ...own, fieldText: 'snow', inSession: true })).not.toContain(presets().saveHere);
    const rows = presetMenuEntries({ ...own, fieldText: 'snow' });
    expect(rows.at(-1)).toMatchObject({ value: 'delete', kbd: 'Del', danger: true });
    expect(
      rows.find((one) => typeof one !== 'string' && 'value' in one && one.value === 'rename'),
    ).toMatchObject({
      kbd: 'F2',
    });
  });

  it('reads the row values back', () => {
    expect(itemIdOf('item:pre_1')).toBe('pre_1');
    expect(itemIdOf('save')).toBeNull();
    expect(wordOf('word:3:a:b.safetensors')).toEqual({ folder: 'a:b.safetensors', index: 3 });
    expect(wordOf('word:x:a')).toBeNull();
    expect(wordOf('back')).toBeNull();
  });
});
