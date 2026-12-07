import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { engineEndedText } from './engine-moved.ts';

import type { EnvironmentStatus } from '@onart/contracts';

const env = () => w().web.entities.environment;
const installed = (over: Partial<Extract<EnvironmentStatus, { state: 'installed' }>> = {}) =>
  ({ state: 'installed', version: 'v0.44.2', lock: 'a'.repeat(64), ...over }) as const;

describe('the line that tells an engine install or update ended', () => {
  it('names the version a first install brought', () => {
    expect(engineEndedText(installed())).toBe(env().engineInstalled('v0.44.2'));
  });

  it('names the other parts an update moved, and only them when ComfyUI stayed', () => {
    const both = {
      which: ['comfyui' as const, 'packages' as const],
      from: 'v0.40.0',
      to: 'v0.44.2',
    };
    expect(engineEndedText(installed({ updated: both }))).toBe(
      env().engineUpdated(`ComfyUI v0.40.0 → v0.44.2, ${env().parts.packages}`),
    );
    const pack = { which: ['pack' as const], from: 'v0.44.2', to: 'v0.44.2' };
    expect(engineEndedText(installed({ updated: pack }))).toBe(
      env().engineUpdated(env().parts.pack),
    );
  });

  it('says nothing for a status that is not an installed engine', () => {
    expect(engineEndedText({ state: 'failed', reason: 'x' })).toBeNull();
  });
});
