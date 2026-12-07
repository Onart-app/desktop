import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { frameFixture, importedFixture } from '../../testing/fixtures.ts';
import {
  frameNames,
  frameTip,
  jobCard,
  requestRatio,
  revivableName,
  trashSource,
} from './frame-params.ts';

import type { ModelInfo } from '@onart/contracts';

const NAMES = { model: 'Qwen-Image 2.1', profile: 'Стандарт' };

describe('the names of a frame', () => {
  const model = {
    id: 'qwen',
    name: 'Qwen-Image 2.1',
    profiles: [
      { name: 'standard', label: 'Standard' },
      { name: 'poster', label: 'Poster' },
    ],
  } as unknown as ModelInfo;

  it('says a built-in profile as the panel does, and an adapter’s own by its label', () => {
    expect(frameNames(model, frameFixture('frm_0000000001')).profile).toBe(
      w().web.shared.lib.profileWords.standard,
    );
    expect(frameNames(model, frameFixture('frm_0000000001', { profile: 'poster' })).profile).toBe(
      'Poster',
    );
  });
});

const PROMPT = ['a fox in snow,', 'soft light'].join('\n');

describe('the ratio a request set', () => {
  it('is a named ratio as set, an exact size in lowest terms, or the nearest ratio offered with ≈ when a term would pass two digits', () => {
    expect(requestRatio('16:9')).toEqual({ ratio: '16:9', approx: false });
    expect(requestRatio({ width: 1024, height: 1536 })).toEqual({ ratio: '2:3', approx: false });
    expect(requestRatio({ width: 1361, height: 765 })).toEqual({ ratio: '16:9', approx: true });
    expect(requestRatio({ width: 2399, height: 1000 }, ['16:9', '21:9'])).toEqual({
      ratio: '21:9',
      approx: true,
    });
  });
});

describe('a tile’s hint', () => {
  const frame = frameFixture('frm_0000000001', {
    prompt: PROMPT,
    loras: [{ name: 'style/ink.safetensors', sha256: 'c'.repeat(64), strength: 0.75 }],
  });

  it('is the name, a row of the model, the ratio and the steps, and the prompt: nothing else of the run', () => {
    const tip = frameTip(frame, NAMES, false);
    expect(tip.head).toEqual(['fox_frm_0000000001.png']);
    expect(tip.cells).toEqual([
      { icon: 'model-diffusion', value: 'Qwen-Image 2.1' },
      { icon: 'ratio-2-3', value: '2:3' },
      { icon: 'steps', value: '25' },
    ]);
    expect(tip.prompt).toBe('a fox in snow, soft light');
    // the strengths, the seed, the LoRAs, the profile and the size class are the viewer's
    for (const word of ['2,5', '4242', 'ink', 'Стандарт', 'Розмір', 'Сид', 'Кроки']) {
      expect(tip.text).not.toContain(word);
    }
  });

  it('puts the request’s ratio in the row, the size’s own where the request set none, and none for an imported picture', () => {
    const wide = frameFixture('frm_0000000001', { width: 1024, height: 576 });
    expect(frameTip(wide, NAMES, false, { request: { aspect: '21:9' } }).cells[1]).toEqual({
      icon: 'ratio-21-9',
      value: '21:9',
    });
    expect(frameTip(wide, NAMES, false, { size: '1920×1080' }).cells[1]?.value).toBe(
      '16:9 1920×1080',
    );
    expect(frameTip(wide, NAMES, false).cells[1]?.value).toBe('16:9');
  });

  it('shows the whole prompt while Shift is held', () => {
    const tip = frameTip(frame, NAMES, true);
    expect(tip.prompt).toBe(PROMPT);
    expect(tip.whole).toBe(true);
  });

  it('tells an imported picture’s name only', () => {
    const tip = frameTip(importedFixture('frm_0000000002'), {}, false);
    expect(tip.head).toEqual(['photo_frm_0000000002.jpg']);
    expect(tip.cells).toEqual([]);
    expect(tip.prompt).toBe('');
  });
});
describe('a tile in work’s card', () => {
  const model = {
    id: 'qwen',
    name: 'Qwen-Image 2.1',
    profiles: [{ name: 'standard', label: 'Standard' }],
  } as unknown as ModelInfo;
  const settled = {
    profile: 'standard',
    width: 1920,
    height: 1080,
    steps: 25,
    cfg: 2.5,
    loras: [],
  };
  const job = { model: 'qwen', prompt: PROMPT, settled };

  it('says the finished tile’s cells from what core settled, with the size beside the ratio', () => {
    const card = jobCard(job, model, false);
    expect(card.head).toEqual([w().web.shared.lib.profileWords.standard]);
    expect(card.cells.map((cell) => cell.value)).toEqual([
      'Qwen-Image 2.1',
      '16:9 1920×1080',
      '25',
    ]);
    expect(card.prompt).toBe('a fox in snow, soft light');
    expect(jobCard(job, model, true).prompt).toBe(PROMPT.trim());
  });

  it('has no head while the profile’s name is unknown, and the model’s id while the list has not loaded', () => {
    const card = jobCard({ ...job, settled: { ...settled, profile: 'custom' } }, undefined, false);
    expect(card.head).toEqual([]);
    expect(card.cells[0]?.value).toBe('qwen');
  });
});

describe('the trash’s words for a frame of a deleted project', () => {
  const tombstone = frameFixture('frm_0000000003', { projectDeleted: true, projectName: 'Banner' });

  it('reads «з видаленої колекції <name>» and only for such a frame', () => {
    expect(trashSource(tombstone)).toBe(w().web.entities.frame.fromDeletedCollection('Banner'));
    expect(trashSource(frameFixture('frm_0000000004'))).toBeUndefined();
  });

  it('names the project that can come back whole only for a frame of a project sent to the trash', () => {
    expect(revivableName(tombstone)).toBeUndefined();
    expect(revivableName({ ...tombstone, projectTrashed: true })).toBe('Banner');
    expect(revivableName(frameFixture('frm_0000000004'))).toBeUndefined();
  });
});
