import { describe, expect, it } from 'vitest';

import { useDownloadNotes } from './download-notes.ts';
import { fileKey } from './hub-words.ts';

import type { DownloadEvent } from './download-notes.ts';

const event = (
  state: DownloadEvent['state'],
  over: Partial<DownloadEvent> = {},
): DownloadEvent => ({
  repo: 'a/b',
  path: 'c.gguf',
  name: 'hf\\a\\b\\c.gguf',
  state,
  ...over,
});

describe('useDownloadNotes', () => {
  it('keeps the last failure of a file until it is queued again', () => {
    const notes = useDownloadNotes<DownloadEvent>(() => true);
    notes.note(event('failed', { error: { reason: 'integrity', message: 'raw' } }));
    expect(notes.failures.value[fileKey('a/b', 'c.gguf')]).toEqual({
      reason: 'integrity',
      message: 'raw',
    });
    notes.note(event('failed'));
    expect(notes.failures.value[fileKey('a/b', 'c.gguf')]?.reason).toBe('other');
    notes.note(event('queued'));
    expect(notes.failures.value).toEqual({});
  });

  it('counts an arrival up once for each file the catalog says arrives', () => {
    const notes = useDownloadNotes<DownloadEvent>((one) => one.path.endsWith('.gguf'));
    notes.note(event('downloaded'));
    notes.note(event('downloaded', { path: 'mmproj.bin' }));
    notes.note(event('downloaded', { name: 'second' }));
    expect(notes.downloaded.value).toEqual({ seq: 2, name: 'second' });
  });
});
