import { describe, expect, it } from 'vitest';

import { readSlice } from './hf-body.ts';

/** A response whose body arrives in the given pieces. */
const pieces = (...parts: string[]): Response =>
  new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const part of parts) {
          controller.enqueue(new TextEncoder().encode(part));
        }
        controller.close();
      },
    }),
  );

const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

describe('readSlice', () => {
  it('reads the whole body when it fits', async () => {
    const { bytes, exceeded } = await readSlice(pieces('ab', 'cd', 'ef'), 0, 10);

    expect(text(bytes)).toBe('abcdef');
    expect(exceeded).toBe(false);
  });

  it('skips bytes across chunk borders and stops at take', async () => {
    const { bytes, exceeded } = await readSlice(pieces('ab', 'cd', 'ef', 'gh'), 3, 3);

    expect(text(bytes)).toBe('def');
    expect(exceeded).toBe(true);
  });

  it('is not exceeded when the body ends exactly at skip + take', async () => {
    const { bytes, exceeded } = await readSlice(pieces('abc', 'def'), 2, 4);

    expect(text(bytes)).toBe('cdef');
    expect(exceeded).toBe(false);
  });

  it('reads nothing past a body shorter than skip, and from a response with no body', async () => {
    expect(text((await readSlice(pieces('ab'), 5, 3)).bytes)).toBe('');
    expect(text((await readSlice(new Response(null), 0, 3)).bytes)).toBe('');
  });

  it('cancels the stream when it stops early', async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new TextEncoder().encode('xxxx'));
      },
      cancel() {
        cancelled = true;
      },
    });

    const { bytes, exceeded } = await readSlice(new Response(body), 0, 6);

    expect(text(bytes)).toBe('xxxxxx');
    expect(exceeded).toBe(true);
    expect(cancelled).toBe(true);
  });
});
