import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../../i18n/index.ts';
import { copyWithToast } from './copy-toast.ts';
import { clearToasts, toasts } from './toasts.ts';

beforeEach(() => {
  setActivePinia(createPinia());
  clearToasts();
});
afterEach(() => {
  vi.unstubAllGlobals();
  clearToasts();
});

describe('copyWithToast', () => {
  it('says what was copied when the clipboard took it', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await copyWithToast('models/a.safetensors', 'Path copied');
    expect(writeText).toHaveBeenCalledWith('models/a.safetensors');
    expect(toasts.map((toast) => toast.text)).toEqual(['Path copied']);
  });

  it('says «Скопійовано» when the caller names nothing, and «Не скопійовано» where there is no clipboard', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.resolve() } });
    await copyWithToast('x');
    vi.stubGlobal('navigator', {});
    await copyWithToast('x', 'Address copied');
    expect(toasts.map((toast) => toast.text)).toEqual([
      w().web.shared.ui.toast.copied,
      w().web.shared.ui.toast.notCopied,
    ]);
  });
});
