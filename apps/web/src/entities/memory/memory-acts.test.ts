import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { clearToasts, toasts } from '../../shared/ui/index.ts';
import { toastRefusal } from './memory-acts.ts';

import type { MemoryActResult } from '@onart/contracts';

beforeEach(() => {
  setActivePinia(createPinia());
  clearToasts();
});
afterEach(clearToasts);

const refusedWith = (code: MemoryActResult['refused'][number]['code']): MemoryActResult =>
  ({ refused: [{ code, part: 'model:x' }] }) as unknown as MemoryActResult;

describe('a refused load in the memory window', () => {
  it('says the engine is missing with the way to download it, and every other refusal in plain words', () => {
    toastRefusal(refusedWith('NO_ENGINE'));
    const [toast] = toasts;
    expect(toast?.text).toBe(w().web.shared.lib.engineWords.engineMissing);
    expect(toast !== undefined && 'action' in toast ? toast.action?.label : null).toBe(
      w().common.engineDownload,
    );

    clearToasts();
    toastRefusal(refusedWith('NO_ROOM'));
    expect(toasts.map((one) => one.text)).toEqual([w().web.entities.memory.noRoom]);
    expect('action' in (toasts[0] ?? {})).toBe(false);
  });
});
