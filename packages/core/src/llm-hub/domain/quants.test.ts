import { describe, expect, it } from 'vitest';

import { classifyGguf } from './files.ts';
import { headerCandidate, judgeQuants, pickProjector } from './quants.ts';

import type { GgufEntry } from './files.ts';

const GIB = 1024 ** 3;
const SHA = 'a'.repeat(64);
const files = (...rows: [string, number][]) =>
  classifyGguf(rows.map(([path, gib]) => ({ path, bytes: Math.round(gib * GIB), sha256: SHA })));
const entry = (label: string, bytes: number, split?: true): GgufEntry => ({
  path: `${label}.gguf`,
  label,
  role: 'model',
  bytes,
  sha256: SHA,
  ...(split === true ? { split } : {}),
});

/** A flat estimate: the files plus 1 GiB. */
const env = (gpuTotalMb: number | null, ramTotalMb: number | null = 65_536) => ({
  gpuTotalMb,
  ramTotalMb,
  needMb: (model: number, projector: number) => (model + projector) / 1024 ** 2 + 1024,
});

describe('pickProjector', () => {
  it('prefers F16, BF16, Q8_0, F32, then the smallest unknown', () => {
    const p = (label: string, bytes = 1): GgufEntry => ({
      ...entry(label, bytes),
      role: 'projector',
    });
    expect(pickProjector([p('F32'), p('Q8_0'), p('BF16'), p('F16')])).toMatchObject({
      label: 'F16',
    });
    expect(pickProjector([p('F32'), p('Q8_0'), p('BF16')])).toMatchObject({ label: 'BF16' });
    expect(pickProjector([p('F32'), p('Q8_0')])).toMatchObject({ label: 'Q8_0' });
    expect(pickProjector([p('odd', 9), p('weird', 3)])).toMatchObject({ label: 'weird' });
    expect(pickProjector([])).toBeUndefined();
  });
});

describe('headerCandidate', () => {
  it('is the first preferred quant the repo has, else the smallest runnable one', () => {
    expect(headerCandidate([entry('Q8_0', 8), entry('Q4_K_M', 4), entry('Q5_K_M', 5)])?.label).toBe(
      'Q5_K_M',
    );
    expect(headerCandidate([entry('Q8_0', 8), entry('IQ3_XS', 3)])?.label).toBe('IQ3_XS');
    expect(headerCandidate([entry('Q6_K', 6, true), entry('Q8_0', 8)])?.label).toBe('Q8_0');
    expect(headerCandidate([entry('Q6_K', 6, true)])).toBeUndefined();
    expect(headerCandidate([])).toBeUndefined();
  });
});

describe('judgeQuants', () => {
  const repo = files(
    ['M-Q8_0.gguf', 8],
    ['M-Q6_K.gguf', 6],
    ['M-Q4_K_M.gguf', 4],
    ['M-IQ2_XS.gguf', 2],
    ['M-Q5_K_M-00001-of-00002.gguf', 5],
    ['mmproj-F16.gguf', 1],
    ['mmproj-BF16.gguf', 1.1],
  );

  it('lists the quants largest first with the need and tier of each, split ones without', () => {
    const judged = judgeQuants(repo, env(12_288));
    expect(judged.quants.map((one) => [one.label, one.fit, one.needMb])).toEqual([
      ['Q8_0', 'full', 8 * 1024 + 1024 + 1024],
      ['Q6_K', 'full', 6 * 1024 + 1024 + 1024],
      ['Q5_K_M', undefined, undefined],
      ['Q4_K_M', 'full', 4 * 1024 + 1024 + 1024],
      ['IQ2_XS', 'full', 2 * 1024 + 1024 + 1024],
    ]);
    expect(judged.quants.find((one) => one.label === 'Q5_K_M')?.split).toBe(true);
  });

  it('recommends the first preferred quant that fits the GPU', () => {
    expect(judgeQuants(repo, env(12_288)).recommended?.label).toBe('Q6_K');
    // 8 GiB: B = 6656; Q6_K needs 8192 (partial), Q5_K_M is split, Q4_K_M needs 6144 (full).
    expect(judgeQuants(repo, env(8192)).recommended?.label).toBe('Q4_K_M');
    expect(
      judgeQuants(repo, env(12_288)).quants.filter((one) => one.recommended === true),
    ).toHaveLength(1);
  });

  it('marks no quant recommended when no preferred one fits, and the repo takes its smallest quant’s fit', () => {
    const tiny = judgeQuants(repo, env(5000));
    expect(tiny.recommended).toBeUndefined();
    // B = 3464, R = 32768: the smallest (IQ2_XS, 4096 MiB) fits with the RAM.
    expect(tiny.fit).toBe('partial');
    const hopeless = judgeQuants(repo, env(5000, 1000));
    expect(hopeless.fit).toBe('none');
  });

  it('takes the repo’s fit from the recommended quant', () => {
    expect(judgeQuants(repo, env(12_288)).fit).toBe('full');
  });

  it('adds the studio’s projector to the need and marks it', () => {
    const judged = judgeQuants(repo, env(12_288));
    expect(judged.projectors.map((one) => [one.label, one.recommended])).toEqual([
      ['F16', true],
      ['BF16', undefined],
    ]);
    const plain = judgeQuants(files(['M-Q4_K_M.gguf', 4]), env(12_288));
    expect(plain.quants[0]?.needMb).toBe(4 * 1024 + 1024);
    expect(judged.quants.find((one) => one.label === 'Q4_K_M')?.needMb).toBe(
      4 * 1024 + 1024 + 1024,
    );
  });

  it('judges every fit unknown with no GPU reading, but still sizes the need', () => {
    const judged = judgeQuants(repo, env(null));
    expect(judged.fit).toBe('unknown');
    expect(judged.recommended).toBeUndefined();
    expect(judged.quants.find((one) => one.label === 'Q6_K')).toMatchObject({
      fit: 'unknown',
      needMb: 8192,
    });
  });

  it('has an unknown fit and no recommendation for a repo of split files only', () => {
    const judged = judgeQuants(files(['M-Q4_K_M-00001-of-00002.gguf', 4]), env(12_288));
    expect(judged.fit).toBe('unknown');
    expect(judged.recommended).toBeUndefined();
  });

  it('takes the smaller of two files with the same label', () => {
    const twin = judgeQuants(files(['a/M-Q6_K.gguf', 7], ['b/M-Q6_K.gguf', 6]), env(12_288));
    expect(twin.recommended?.path).toBe('b/M-Q6_K.gguf');
  });
});
