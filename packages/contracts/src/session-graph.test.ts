import { describe, expect, it } from 'vitest';

import { AppError } from './app-error.ts';
import { sessionGraph } from './session-graph.ts';

import type { ComfyGraph } from './adapter-object-info.ts';

const GRAPH: ComfyGraph = {
  '1': { class_type: 'LoadImage', inputs: { image: `${'a'.repeat(64)}.png` } },
  '2': { class_type: 'VAEEncode', inputs: { pixels: ['1', 0], vae: ['9', 0] } },
  '3': { class_type: 'SaveImage', inputs: { images: ['2', 0], filename_prefix: 'onart/job_1' } },
};

/** `GRAPH` with one more node. */
const withNode = (class_type: string): ComfyGraph => ({
  ...GRAPH,
  '4': { class_type, inputs: { images: ['2', 0] } },
});

describe('sessionGraph', () => {
  it('ends in OnartSaveMemory and reads through OnartLoadMemory, links and ids intact', () => {
    expect(sessionGraph(GRAPH)).toEqual({
      '1': { class_type: 'OnartLoadMemory', inputs: { image: `${'a'.repeat(64)}.png` } },
      '2': GRAPH['2'],
      '3': { class_type: 'OnartSaveMemory', inputs: { images: ['2', 0] } },
    });
  });

  it('takes a PreviewImage as the one output too', () => {
    const preview: ComfyGraph = {
      ...GRAPH,
      '3': { class_type: 'PreviewImage', inputs: { images: ['2', 0] } },
    };
    expect(sessionGraph(preview)['3']).toEqual({
      class_type: 'OnartSaveMemory',
      inputs: { images: ['2', 0] },
    });
  });

  it('leaves its argument alone, and a graph with neither node comes back equal', () => {
    const before = JSON.stringify(GRAPH);
    sessionGraph(GRAPH);
    expect(JSON.stringify(GRAPH)).toBe(before);
    const other: ComfyGraph = { '1': { class_type: 'KSampler', inputs: { seed: 1 } } };
    expect(sessionGraph(other)).toEqual(other);
  });

  it('is idempotent: a graph already in its session form comes back equal', () => {
    const once = sessionGraph(GRAPH);
    expect(sessionGraph(once)).toEqual(once);
  });

  it.each(['SaveAnimatedWEBP', 'PreviewAudio'])(
    'refuses a graph with an output node it does not know (%s): it would write a file',
    (name) => {
      expect(() => sessionGraph(withNode(name))).toThrow(AppError);
      expect(() => sessionGraph(withNode(name))).toThrow(/must end in one/u);
    },
  );

  it.each(['LoadImageMask', 'LoadVideo', 'LoadAudio'])(
    'refuses a file-reading node it does not know (%s): nothing is staged in input\\ in a session',
    (name) => {
      try {
        sessionGraph(withNode(name));
        expect.unreachable();
      } catch (error) {
        expect(error).toBeInstanceOf(AppError);
        expect((error as AppError).code).toBe('INVALID_INPUT');
        expect((error as AppError).details).toEqual({ classes: [name] });
      }
    },
  );

  it('refuses a second output beside the first: the take pops the oldest picture, so it could file the wrong one', () => {
    try {
      sessionGraph(withNode('PreviewImage'));
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('INVALID_INPUT');
    }
  });
});
