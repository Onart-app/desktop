import { INSTALL_STEP_IDS } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { engineReadiness, noEngine, readinessOf, readinessText } from './readiness.ts';

import type { Readiness } from './readiness.ts';
import type { EnvironmentStatus, ModelInfo, ModelTargetFiles } from '@onart/contracts';

const LOCK = 'a'.repeat(64);
const installed: EnvironmentStatus = { state: 'installed', version: 'v1', lock: LOCK };
const installing: EnvironmentStatus = {
  state: 'installing',
  step: 'packages',
  index: 4,
  total: INSTALL_STEP_IDS.length,
  label: 'Packages',
};

const model = (engine: 'comfy' | 'stub' = 'comfy'): ModelInfo =>
  ({ id: 'qwen', name: 'Qwen', engine, default: true }) as ModelInfo;

const file = (
  role: string,
  label: string,
  bytes: number,
  { chosen = true, present = false }: { chosen?: boolean; present?: boolean } = {},
) => ({
  role,
  name: `${role}.safetensors`,
  folder: 'f',
  bytes,
  status: present
    ? { state: 'present' as const, root: 'r', readOnly: false, path: 'p' }
    : { state: 'missing' as const },
  variant: {
    id: label.toLowerCase(),
    label,
    origin: 'official' as const,
    cpu: false,
    default: true,
    chosen,
  },
});

const target = (files: ReturnType<typeof file>[]): ModelTargetFiles => ({
  id: 'qwen',
  kind: 'model',
  complete: files.every((one) => one.status.state === 'present'),
  files,
});

const read = (over: Partial<Parameters<typeof readinessOf>[0]> = {}): Readiness =>
  readinessOf({ environment: installed, models: [model()], model: model(), ...over });

describe('readinessOf', () => {
  it('is ready when the engine, the model and its files are in place', () => {
    const ready = read({ files: target([file('diffusion', 'INT4', 100, { present: true })]) });
    expect(ready).toEqual({ kind: 'ready' });
    expect(readinessText(ready)).toBeNull();
    expect(noEngine(ready)).toBe(false);
  });

  it('claims nothing while the install, the list or the files are not read yet', () => {
    expect(readinessOf({ environment: undefined, models: undefined, model: undefined })).toEqual({
      kind: 'ready',
    });
  });

  it('keeps an engine usable when a run failed but its install record still stands', () => {
    const failedSync = { state: 'failed', reason: 'refused', version: 'v0.3.4', retry: 'sync' };
    expect(read({ environment: failedSync as never })).toEqual({ kind: 'ready' });
  });

  it('says the install runs and where it is, without refusing a send', () => {
    const lacking = read({ environment: installing });
    expect(lacking).toEqual({
      kind: 'engine-installing',
      index: 4,
      total: INSTALL_STEP_IDS.length,
    });
    expect(readinessText(lacking)).toBe(
      w().web.entities.environment.installingAt(
        w().web.entities.environment.position('4', String(INSTALL_STEP_IDS.length)),
      ),
    );
    expect(noEngine(lacking)).toBe(false);
  });

  it('words a failed install by its typed cause, and as a missing engine without one', () => {
    const base = { state: 'failed', reason: 'boom' } as const;
    const full = read({
      environment: { ...base, failure: { kind: 'disk-full', way: 'free-space' } },
    });
    const missing = w().web.shared.lib.engineWords.engineMissing;
    expect(readinessText(full)).toBe(
      `${missing}: ${w().web.entities.environment.failure.diskFull}`,
    );
    expect(readinessText(read({ environment: base }))).toBe(missing);
    expect(noEngine(full)).toBe(true);
  });

  it('does not ask a model that does not run on the engine to wait for it', () => {
    expect(read({ environment: { state: 'not-installed' }, model: model('stub') })).toEqual({
      kind: 'ready',
    });
  });

  it('says there is no image model', () => {
    expect(read({ models: [], model: undefined })).toEqual({ kind: 'no-model' });
  });

  it('names the chosen model’s missing files by variant, with their size', () => {
    const lacking = read({
      files: target([
        file('diffusion', 'INT4', 100),
        file('vae', 'INT4', 20),
        file('diffusion', 'BF16', 999, { chosen: false }),
        file('textEncoder', 'BF16', 7, { present: true }),
      ]),
    });
    expect(lacking).toMatchObject({ kind: 'files-missing', bytes: 120 });
    expect(readinessText(lacking)).toBe(
      w().web.shared.lib.engineWords.modelFilesMissingText('INT4'),
    );
  });

  it('puts the engine before the files', () => {
    const lacking = read({
      environment: { state: 'not-installed' },
      files: target([file('diffusion', 'INT4', 100)]),
    });
    expect(lacking.kind).toBe('engine-absent');
  });
});

describe('engineReadiness', () => {
  it('reads the engine alone, whatever the model', () => {
    expect(engineReadiness({ state: 'not-installed' }).kind).toBe('engine-absent');
    expect(engineReadiness({ state: 'failed', reason: 'x' }).kind).toBe('engine-failed');
    expect(engineReadiness(installing).kind).toBe('engine-installing');
    expect(engineReadiness(installed, 'starting').kind).toBe('engine-starting');
    expect(engineReadiness(installed, 'stopped').kind).toBe('ready');
    expect(engineReadiness(undefined).kind).toBe('ready');
  });
});
