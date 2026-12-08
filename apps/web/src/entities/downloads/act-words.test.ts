import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { actFailureLine } from './act-words.ts';

describe('the reason an act’s file failed', () => {
  it('is said in the update’s own failure words for its installer', () => {
    const text = w().web.widgets.cSettingsUpdate.failures;

    expect(actFailureLine('update', 'low-disk')).toBe(text['no-room']);
    expect(actFailureLine('update', 'integrity')).toBe(text['hash-differs']);
    expect(actFailureLine('update', 'network')).toBe(text['download-failed']);
  });

  it('is said in the install’s own failure words for the engine and llama.cpp', () => {
    const text = w().web.entities.environment.failure;

    expect(actFailureLine('engine', 'low-disk')).toBe(text.diskFull);
    expect(actFailureLine('llama', 'network')).toBe(text.network);
    expect(actFailureLine('engine', 'integrity')).toBe(text.supply);
  });
});
