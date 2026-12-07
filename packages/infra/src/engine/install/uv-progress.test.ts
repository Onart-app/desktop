import { describe, expect, it } from 'vitest';

import { makeLineSplitter, parseUvDownload, parseUvProgress } from './uv-progress.ts';

describe('parseUvProgress', () => {
  it('reads the summary lines uv prints on stderr', () => {
    expect(parseUvProgress('Resolved 93 packages in 1.20s')).toEqual({
      phase: 'Resolved',
      count: 93,
    });
    expect(parseUvProgress('Prepared 1 package in 4s')).toEqual({ phase: 'Prepared', count: 1 });
    expect(parseUvProgress('Installed 93 packages in 2s')).toEqual({
      phase: 'Installed',
      count: 93,
    });
    expect(parseUvProgress('  Audited 5 packages in 12ms')).toEqual({ phase: 'Audited', count: 5 });
  });

  it('ignores per-package lines and other output', () => {
    expect(parseUvProgress(' + torch==2.10.0+cu130')).toBeUndefined();
    expect(parseUvProgress('Downloading torch (2.6GiB)')).toBeUndefined();
    expect(parseUvProgress('warning: Resolved 3 packages? no')).toBeUndefined();
  });
});

describe('parseUvDownload', () => {
  it('reads the start of a file with its size and its end', () => {
    expect(parseUvDownload('Downloading torch (2.6GiB)')).toEqual({
      kind: 'start',
      name: 'torch',
      bytes: Math.round(2.6 * 1024 ** 3),
    });
    expect(
      parseUvDownload(' Downloading cpython-3.12.12-windows-x86_64-none (download) (20.9MiB)'),
    ).toEqual({
      kind: 'start',
      name: 'cpython-3.12.12-windows-x86_64-none',
      bytes: Math.round(20.9 * 1024 ** 2),
    });
    expect(parseUvDownload('Downloaded torch')).toEqual({ kind: 'end', name: 'torch' });
  });

  it('ignores a summary and a package line', () => {
    expect(parseUvDownload('Prepared 3 packages in 4s')).toBeUndefined();
    expect(parseUvDownload(' + torch==2.10.0+cu130')).toBeUndefined();
  });
});

describe('makeLineSplitter', () => {
  it('joins chunks into lines and accepts \\r\\n', () => {
    const lines: string[] = [];
    const splitter = makeLineSplitter((line) => lines.push(line));
    splitter.push('Resolv');
    splitter.push('ed 3 packages\r\nPrep');
    splitter.push('ared 3 packages\nlast');
    expect(lines).toEqual(['Resolved 3 packages', 'Prepared 3 packages']);
    splitter.flush();
    expect(lines.at(-1)).toBe('last');
  });
});
