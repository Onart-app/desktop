import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { refusalOf } from './failures.ts';

const refused = (data: unknown) =>
  Object.assign(new Error('English words'), { code: 'CONFLICT', data });
const nameOf = (target: string, role: string): string | undefined =>
  target === 'qwen' && role === 'vae' ? 'qwen_image_vae.safetensors' : undefined;

describe('refusalOf', () => {
  it('reads the reason from the details, never from the English message', () => {
    const { refusals } = w().web.shared.lib.hubWords;
    expect(refusalOf(refused({ reason: 'no-model-root' }), nameOf)).toEqual([
      refusals['no-model-root'],
    ]);
    expect(refusalOf(refused({ reason: 'stopping' }), nameOf)).toEqual([refusals.stopping]);
  });

  it('names the shadowing file, and keeps a line without a name', () => {
    expect(
      refusalOf(
        refused({ reason: 'shadowed', target: 'qwen', role: 'vae', path: 'C:\\x' }),
        nameOf,
      ),
    ).toEqual([w().web.entities.modelFiles.shadowed('qwen_image_vae.safetensors')]);
    expect(refusalOf(refused({ reason: 'shadowed' }), nameOf)).toEqual([
      w().web.entities.modelFiles.shadowed(w().web.entities.modelFiles.file),
    ]);
  });

  it('answers «Бекенд не відповідає» for anything else', () => {
    const silent = [w().common.backendSilent];
    expect(refusalOf(new Error('network'), nameOf)).toEqual(silent);
    expect(refusalOf(refused({ reason: 'new-thing' }), nameOf)).toEqual(silent);
    expect(refusalOf(null, nameOf)).toEqual(silent);
  });
});
