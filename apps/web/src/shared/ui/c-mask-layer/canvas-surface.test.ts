import { afterEach, describe, expect, it, vi } from 'vitest';

import { canvasSurfaces } from './canvas-surface.ts';

/** A 2D context that records what is read from it. */
function recordingContext(canvas: HTMLCanvasElement, readable: boolean) {
  const reads: string[] = [];
  const context = {
    canvas,
    readable,
    reads,
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    clearRect: vi.fn(),
    drawImage: vi.fn(),
    putImageData: vi.fn(),
    getImageData: (_x: number, _y: number, width: number, height: number) => {
      reads.push('read');
      return { data: new Uint8ClampedArray(width * height * 4) };
    },
  };
  return context;
}

type Recording = ReturnType<typeof recordingContext>;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the canvas surface', () => {
  it('reads pixels only through a scratch canvas made for readbacks, never from the drawing canvas', async () => {
    const contexts: Recording[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
      _kind: string,
      options?: { willReadFrequently?: boolean },
    ) {
      const one = recordingContext(this, options?.willReadFrequently === true);
      contexts.push(one);
      return one as unknown as CanvasRenderingContext2D;
    } as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done: BlobCallback) => {
      done(new Blob(['png']));
    });
    const surface = canvasSurfaces.create({ width: 64, height: 48 });
    surface.stroke({ tool: 'brush', size: 8, points: [{ x: 10, y: 10 }] });
    expect(surface.isEmpty({ x: 0, y: 0, width: 20, height: 20 })).toBe(true);
    expect(surface.isEmpty({ x: 0, y: 0, width: 64, height: 48 })).toBe(true);
    expect(await surface.png()).toBeInstanceOf(Blob);
    const read = contexts.filter((one) => one.reads.length > 0);
    expect(read.length).toBeGreaterThan(0);
    // every read went to a context made with `willReadFrequently`
    expect(read.every((one) => one.readable)).toBe(true);
  });
});
