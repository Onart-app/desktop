import type { HelperRow } from '@onart/contracts';

/** A helper row for tests: Remacri, the upscaler's crown, not on this PC unless `over` says so. */
export function helperRow(over: Partial<HelperRow> = {}): HelperRow {
  return {
    id: 'upscaler:4x_foolhardy_Remacri.pth',
    kind: 'upscaler',
    name: 'Remacri',
    file: '4x_foolhardy_Remacri.pth',
    runner: 'upscale',
    license: 'CC-BY-NC-SA-4.0',
    licenseClass: 'no',
    scale: 4,
    tags: [],
    bytes: 67_000_000,
    source: 'seed',
    provider: 'openmodeldb',
    state: { state: 'missing' },
    crown: true,
    advised: true,
    removable: false,
    ...over,
  };
}
