import { join } from 'node:path';

import { ShellRecordSchema } from '@onart/contracts/light';
import { describe, expect, it } from 'vitest';

import { fileShellRecord, shellRecordFile } from './shell-record.ts';
import { fakeFiles } from './testing/fakes-folder.ts';

import type { ProcessFacts, ProcessLook } from './process-look.ts';

const DATA = join('E:\\', 'scratch', 'data');
const FACTS: ProcessFacts = {
  startedAt: '2026-10-24T09:00:00.123Z',
  exePath: 'E:\\Studio\\electron.exe',
};

/** A look at a process table of one process. */
const lookAt = (found: ProcessFacts | undefined): ProcessLook => ({
  alive: () => found !== undefined,
  describe: () => Promise.resolve(found),
});

describe('fileShellRecord', () => {
  it('writes this process by its PID, start and image, in the shape the server reads, and null at the clear', async () => {
    const files = fakeFiles();
    const record = fileShellRecord(DATA, {
      files,
      look: lookAt(FACTS),
      pid: 5150,
      now: () => new Date('2026-10-24T09:00:05.000Z'),
    });

    await record.write();

    const file = shellRecordFile(DATA);
    expect(file).toBe(join(DATA, 'run', 'shell.json'));
    expect(ShellRecordSchema.parse(JSON.parse(files.texts.get(file) ?? ''))).toEqual({
      pid: 5150,
      facts: FACTS,
      recordedAt: '2026-10-24T09:00:05.000Z',
    });

    await record.clear();
    expect(JSON.parse(files.texts.get(file) ?? '')).toBeNull();
  });

  it('records nothing for a process the look cannot describe, and lets a write under way finish before the null', async () => {
    const none = fakeFiles();
    await fileShellRecord(DATA, { files: none, look: lookAt(undefined), pid: 5150 }).write();
    expect(none.texts.size).toBe(0);

    const files = fakeFiles();
    let found: (facts: ProcessFacts) => void = () => undefined;
    const slow: ProcessLook = {
      alive: () => true,
      describe: () =>
        new Promise((resolve) => {
          found = resolve;
        }),
    };
    const record = fileShellRecord(DATA, { files, look: slow, pid: 5150 });
    const writing = record.write();
    const clearing = record.clear();
    found(FACTS);
    await Promise.all([writing, clearing]);

    expect(JSON.parse(files.texts.get(shellRecordFile(DATA)) ?? '')).toBeNull();
  });
});
