import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { bannerOf } from './hardware.ts';

import type { HardwareBanner } from './hardware.ts';
import type { EnvironmentStatus, HardwareSummary } from '@onart/contracts';

const summary = (patch: Partial<HardwareSummary>): HardwareSummary => ({
  build: 'cu130',
  tier: 'good',
  budgetMb: 24_576,
  device: { vendor: 'nvidia', name: 'GeForce RTX 3090' },
  warnings: [],
  ...patch,
});

const LOCK = 'a'.repeat(64);
const MISSING: EnvironmentStatus = { state: 'not-installed' };
const INSTALLED: EnvironmentStatus = { state: 'installed', version: 'v0.40.0', lock: LOCK };
const here = { download: true } as const;

const hw = () => w().web.entities.environment.hardware;
const nvidia = (name: string) => ({ vendor: 'nvidia', name }) as const;

/** The eight classes of PC the studio knows, each with the banner it must show while no engine is installed. */
const CLASSES: readonly [string, HardwareSummary, () => Omit<HardwareBanner, 'tier'>][] = [
  [
    'nvidia 24 GB',
    summary({}),
    () => ({
      title: hw().titleGood,
      facts: [hw().device('GeForce RTX 3090'), hw().vram('24GB')],
      warnings: [],
      act: 'download',
      foot: hw().engineCost,
    }),
  ],
  [
    'nvidia 12 GB',
    summary({ budgetMb: 12_282, device: nvidia('GeForce RTX 4070 SUPER') }),
    () => ({
      title: hw().titleGood,
      facts: [hw().device('GeForce RTX 4070 SUPER'), hw().vram('12GB')],
      warnings: [],
      act: 'download',
      foot: hw().engineCost,
    }),
  ],
  [
    'nvidia 8 GB',
    summary({ tier: 'small', budgetMb: 8192, device: nvidia('GeForce RTX 3060 Ti') }),
    () => ({
      title: hw().titleSmall,
      facts: [hw().device('GeForce RTX 3060 Ti'), hw().vram('8GB')],
      warnings: [],
      act: 'download',
      foot: hw().engineCost,
    }),
  ],
  [
    'nvidia 4 GB',
    summary({ tier: 'small', budgetMb: 4096, device: nvidia('GeForce GTX 1650') }),
    () => ({
      title: hw().titleSmall,
      // the card's 4GB is labelled, so the engine's 4GB in the foot never stands as a second bare figure
      facts: [hw().device('GeForce GTX 1650'), hw().vram('4GB')],
      warnings: [],
      act: 'download',
      foot: hw().engineCost,
    }),
  ],
  [
    'nvidia on an old driver',
    summary({ build: 'cu126', warnings: ['old-driver'] }),
    () => ({
      title: hw().titleGood,
      facts: [hw().device('GeForce RTX 3090'), hw().vram('24GB')],
      warnings: [hw().oldDriver],
      act: 'download',
      foot: hw().engineCost,
    }),
  ],
  [
    'amd, unverified',
    summary({
      build: 'rocm',
      budgetMb: 24_560,
      device: { vendor: 'amd', name: 'Radeon RX 7900 XTX' },
      warnings: ['unverified', 'needs-windows-11'],
    }),
    () => ({
      title: hw().titleGood,
      facts: [hw().device('Radeon RX 7900 XTX'), hw().vram('24GB')],
      warnings: [hw().unverified('AMD', 'Onart'), hw().needsWindows11],
      act: 'download',
      foot: hw().engineCost,
    }),
  ],
  [
    'intel, unverified',
    summary({
      build: 'xpu',
      tier: 'small',
      budgetMb: 16_384,
      device: { vendor: 'intel', name: 'Arc A770' },
      warnings: ['unverified'],
    }),
    () => ({
      title: hw().titleSmall,
      facts: [hw().device('Arc A770'), hw().vram('16GB')],
      warnings: [hw().unverified('Intel', 'Onart')],
      act: 'download',
      foot: hw().engineCost,
    }),
  ],
  [
    'no video card',
    summary({ build: 'cpu', tier: 'none', budgetMb: null, device: null }),
    () => ({
      title: hw().titleNone,
      facts: [hw().noDevice],
      warnings: [],
      // no download and no cost of one: the studio draws through the servers
      act: 'connect-server',
      foot: null,
    }),
  ],
];

describe('bannerOf, one row a class of PC', () => {
  it.each(CLASSES)('%s', (_name, hardware, expected) => {
    expect(bannerOf(hardware, MISSING, here)).toEqual({ tier: hardware.tier, ...expected() });
  });
});

describe('bannerOf', () => {
  it('shows no banner for a PC that is not read', () => {
    expect(bannerOf(undefined, MISSING, here)).toBeNull();
    expect(bannerOf(summary({ tier: 'unknown', budgetMb: null }), MISSING, here)).toBeNull();
  });

  it('stands only where it has an act or a warning: a good PC with the engine installed and nothing to warn of shows none', () => {
    expect(bannerOf(summary({}), INSTALLED, here)).toBeNull();
    expect(bannerOf(summary({ warnings: ['old-driver'] }), INSTALLED, here)).toMatchObject({
      act: null,
      warnings: [hw().oldDriver],
    });
    const none = summary({ tier: 'none', build: 'cpu', budgetMb: null, device: null });
    expect(bannerOf(none, INSTALLED, here)?.act).toBe('connect-server');
    expect(bannerOf(summary({ tier: 'small' }), INSTALLED, here)?.title).toBe(hw().titleSmall);
  });

  it('offers the download only where this device may start it and the engine is missing', () => {
    const small = summary({ tier: 'small' });
    expect(bannerOf(small, MISSING, { download: false })?.act).toBeNull();
    expect(bannerOf(small, undefined, here)?.act).toBeNull();
    expect(
      bannerOf(
        small,
        { state: 'installing', step: 'python', index: 1, total: 11, label: 'python' },
        here,
      )?.act,
    ).toBeNull();
  });

  it('offers the servers, never the download, to a PC with a card while local generation is off', () => {
    expect(bannerOf(summary({}), MISSING, { download: true, local: false })?.act).toBe(
      'connect-server',
    );
    expect(bannerOf(summary({}), MISSING, { download: true, local: true })?.act).toBe('download');
  });
});
