import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parseWindowsAdapters, readWindowsAdapters } from './windows-hardware.ts';

const fixture = (name: string): string =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

describe('parseWindowsAdapters', () => {
  it('reads the adapters of this PC from a recorded output: the registry figure wins over the capped CIM one', () => {
    expect(parseWindowsAdapters(fixture('windows-adapters.json'))).toEqual([
      {
        vendor: 'nvidia',
        name: 'NVIDIA GeForce RTX 3090',
        vramMb: 24_576,
        integrated: false,
        driver: '617.42',
        computeCap: null,
      },
      {
        vendor: 'other',
        name: 'SuperDisplay Virtual Adapter',
        vramMb: null,
        integrated: false,
        driver: '1.37.24.257',
        computeCap: null,
      },
    ]);
  });

  // The next four outputs are written by hand in the script's form (no such PC was at hand): the vendor ids and names are real.
  it.each([
    {
      file: 'windows-adapters.synthesized-amd.json',
      gpu: { vendor: 'amd', name: 'AMD Radeon RX 7900 XTX', vramMb: 24_560 },
    },
    {
      file: 'windows-adapters.synthesized-arc.json',
      gpu: { vendor: 'intel', name: 'Intel(R) Arc(TM) A770 Graphics', vramMb: 16_384 },
    },
  ])('reads $file as a $gpu.vendor card by its PCI vendor id', ({ file, gpu }) => {
    expect(parseWindowsAdapters(fixture(file))).toMatchObject([
      { ...gpu, integrated: false, computeCap: null },
    ]);
  });

  it('keeps both adapters of a laptop, the integrated one marked, and turns the NVIDIA driver into its own form', () => {
    expect(parseWindowsAdapters(fixture('windows-adapters.synthesized-laptop.json'))).toMatchObject(
      [
        { vendor: 'intel', vramMb: 1024, integrated: true },
        { vendor: 'nvidia', vramMb: 8188, integrated: false, driver: '560.94' },
      ],
    );
  });

  it('leaves out the basic display adapter, which a single-adapter PC prints as a bare object', () => {
    expect(parseWindowsAdapters(fixture('windows-adapters.synthesized-basic.json'))).toEqual([]);
  });

  it('refuses output that is not the script’s', () => {
    expect(() => parseWindowsAdapters('Get-CimInstance : not recognized')).toThrow();
  });
});

describe('readWindowsAdapters', () => {
  it('runs the script once and parses what it prints', async () => {
    const scripts: string[] = [];
    const gpus = await readWindowsAdapters((script) => {
      scripts.push(script);
      return Promise.resolve(fixture('windows-adapters.synthesized-amd.json'));
    });
    expect(gpus).toHaveLength(1);
    expect(scripts).toHaveLength(1);
    expect(scripts[0]).toContain('Win32_VideoController');
  });
});
