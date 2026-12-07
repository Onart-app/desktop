import { describe, expect, it } from 'vitest';

import { buildLlamaArgs } from './args.ts';

const MODEL = 'E:\\MyStudio\\models\\llm\\Qwen3.5-4B-Q6_K.gguf';
const PROJECTOR = 'E:\\MyStudio\\models\\llm\\mmproj-F16.gguf';

describe('buildLlamaArgs (golden)', () => {
  it('starts the Qwen pair on the GPU: the full fit places every layer', () => {
    expect(
      buildLlamaArgs({
        model: MODEL,
        projector: PROJECTOR,
        port: 9250,
        context: 8192,
        device: 'gpu',
        fit: 'full',
      }),
    ).toEqual([
      '-m',
      MODEL,
      '--mmproj',
      PROJECTOR,
      '--alias',
      'onart-llm',
      '--jinja',
      '--host',
      '127.0.0.1',
      '--port',
      '9250',
      '-c',
      '8192',
      '--reasoning',
      'off',
      '--no-webui',
      '--no-slots',
      '--parallel',
      '1',
      '-ngl',
      'all',
    ]);
  });

  it('leaves out --mmproj for a text-only model', () => {
    const args = buildLlamaArgs({
      model: MODEL,
      port: 9251,
      context: 16_384,
      device: 'gpu',
      fit: 'full',
    });
    expect(args).not.toContain('--mmproj');
    expect(args.slice(0, 3)).toEqual(['-m', MODEL, '--alias']);
    expect(args).toContain('16384');
  });

  it.each(['partial', 'none', 'unknown'] as const)(
    'lets llama.cpp fit the layers for fit %s',
    (fit) => {
      const args = buildLlamaArgs({ model: MODEL, port: 9250, context: 8192, device: 'gpu', fit });
      expect(args.slice(-2)).toEqual(['--fit', 'on']);
      expect(args).not.toContain('-ngl');
    },
  );

  it.each([0, 12, 32])(
    'puts %i layers on the card for «Частково», whatever the fit says',
    (layers) => {
      for (const fit of ['full', 'partial', 'none'] as const) {
        const args = buildLlamaArgs({
          model: MODEL,
          port: 9250,
          context: 8192,
          device: 'gpu',
          fit,
          layers,
        });
        expect(args.slice(-2)).toEqual(['-ngl', String(layers)]);
        expect(args).not.toContain('--fit');
        expect(args).not.toContain('all');
      }
    },
  );

  it('keeps «Авто» as it was with no layers, and ignores the layers on the CPU', () => {
    const base = { model: MODEL, port: 9250, context: 8192, fit: 'partial' as const };
    expect(buildLlamaArgs({ ...base, device: 'gpu', layers: undefined })).toEqual(
      buildLlamaArgs({ ...base, device: 'gpu' }),
    );
    const cpu = buildLlamaArgs({ ...base, device: 'cpu', layers: 12 });
    expect(cpu.slice(-5)).toEqual(['-ngl', '0', '--no-mmproj-offload', '--device', 'none']);
  });

  it('runs on the CPU with no layer on the GPU and the projector kept off it', () => {
    const args = buildLlamaArgs({
      model: MODEL,
      projector: PROJECTOR,
      port: 9250,
      context: 8192,
      device: 'cpu',
      fit: 'full',
    });
    expect(args.slice(-5)).toEqual(['-ngl', '0', '--no-mmproj-offload', '--device', 'none']);
    expect(args).not.toContain('--fit');
  });

  it('carries no sampling flag: sampling goes with each request', () => {
    const args = buildLlamaArgs({
      model: MODEL,
      port: 9250,
      context: 8192,
      device: 'gpu',
      fit: 'full',
    });
    for (const flag of ['--temp', '--top-p', '--top-k', '--min-p', '--presence-penalty']) {
      expect(args).not.toContain(flag);
    }
  });
});
