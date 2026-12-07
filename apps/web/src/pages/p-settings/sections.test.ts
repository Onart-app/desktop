import { describe, expect, it } from 'vitest';

import { SECTIONS, visibleSections } from './sections.ts';

import type { SettingsSection } from './sections.ts';

const stub = (id: string, extra: Partial<SettingsSection> = {}): SettingsSection => ({
  id,
  label: id,
  icon: 'llm',
  widget: {},
  ...extra,
});

describe('the settings sections', () => {
  it('leaves a shell-only section out of a browser', () => {
    const all = [stub('a'), stub('shell', { shell: true })];
    expect(visibleSections(all, false).map((section) => section.id)).toEqual(['a']);
    expect(visibleSections(all, true).map((section) => section.id)).toEqual(['a', 'shell']);
  });

  it('leaves a hidden section out, keeping the order of the others', () => {
    const all = [stub('env'), stub('models', { hidden: true }), stub('llm')];
    expect(visibleSections(all).map((section) => section.id)).toEqual(['env', 'llm']);
    expect(visibleSections([stub('models', { hidden: true })])).toEqual([]);
  });

  it('has unique ids', () => {
    const ids = SECTIONS.map((section) => section.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
