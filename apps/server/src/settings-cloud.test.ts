import { describe, expect, it } from 'vitest';

import { cloudFile, cloudSettingsOf } from './settings-cloud.ts';

import type { CloudFile } from '@onart/contracts';

const both: CloudFile = { fal: 'fal-key', openrouter: 'or-key' };

describe('the connection type chosen in the cloud section', () => {
  it('stores a connected type’s pick as active and keeps every key', () => {
    const file = cloudFile(both, { active: 'openrouter' });

    expect(file).toEqual({ fal: 'fal-key', openrouter: 'or-key', active: 'openrouter' });
    expect(cloudSettingsOf({ cloud: file }, 0).active).toBe('openrouter');
  });

  it('counts the first connected type as chosen while none is stored, and none while none is connected', () => {
    expect(cloudSettingsOf({ cloud: both }, 0).active).toBe('fal');
    expect(cloudSettingsOf({}, 0).active).toBeUndefined();
  });

  it('ignores the pick of a type with no key, and chooses a type when its first key is stored', () => {
    const stayed = cloudFile({ fal: 'fal-key' }, { active: 'openrouter' });
    expect(stayed).toEqual({ fal: 'fal-key' });

    const joined = cloudFile({ fal: 'fal-key' }, { keys: { openrouter: 'or-key' } });
    expect(joined).toEqual({ fal: 'fal-key', openrouter: 'or-key', active: 'openrouter' });
  });

  it('keeps the choice while another key is replaced, and drops it with its own key', () => {
    const chosen = { ...both, active: 'openrouter' } as CloudFile;

    expect(cloudFile(chosen, { keys: { fal: 'fal-new' } })).toEqual({
      fal: 'fal-new',
      openrouter: 'or-key',
      active: 'openrouter',
    });
    const forgotten = cloudFile(chosen, { keys: { openrouter: '' } });
    expect(forgotten).toEqual({ fal: 'fal-key' });
    expect(cloudSettingsOf({ cloud: forgotten }, 0).active).toBe('fal');
  });
});
