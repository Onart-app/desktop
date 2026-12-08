import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeFoldersStudio } from '../testing/folders-studio.ts';
import { until } from '../testing/until.ts';
import {
  choiceOpen,
  notesHave,
  openFolders,
  pressButton,
  typeAndLeave,
  useFoldersHarness,
} from './folders-harness.ts';
import { find } from './settings-harness.ts';

import type { FoldersStudio } from '../testing/folders-studio.ts';

useFoldersHarness();

/** The words under the row of a move that broke while it copied. */
const COPY_FAILED = w().web.entities.galleryMove.copyFailed;

/**
 * Makes the studio's next `folders.move` fail at once, the answer and the event in the order asked. The second of the two
 * is held until the returned `release` is called, so the test reads the screen between them.
 */
function failAtOnce(
  studio: FoldersStudio,
  order: 'event-first' | 'answer-first',
): () => Promise<void> {
  const folders = studio.gallery.studio.client.folders as unknown as {
    move: (input: { kind: 'models' | 'engine' | 'root'; to: string }) => Promise<unknown>;
  };
  let settled = false;
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  folders.move = async (input) => {
    studio.folderMoves.push(structuredClone(input));
    const first = {
      state: 'moving' as const,
      kind: input.kind,
      from: studio.pathsInForce.models ?? '',
      to: input.to,
      phase: 'copying' as const,
      files: 0,
      filesDone: 0,
      bytes: 0,
      bytesDone: 0,
      cancellable: true,
    };
    const failed = {
      state: 'failed' as const,
      kind: input.kind,
      from: first.from,
      to: input.to,
      reason: 'ENOTDIR',
      cause: 'copy' as const,
      copied: 0,
      stayed: 0,
    };
    if (order === 'event-first') {
      studio.emitFolderMove(failed);
      await held;
      settled = true;
    } else {
      void held.then(() => {
        studio.emitFolderMove(failed);
        settled = true;
      });
    }
    return first;
  };
  return async () => {
    release();
    // the first check runs before the held half has gone, so the turn after it lets the app take that half in
    await until(() => {
      expect(settled).toBe(true);
    });
  };
}

describe('a models folder move that fails at once', () => {
  it('stays failed with its retry when the event comes before the answer', async () => {
    const studio = fakeFoldersStudio();
    studio.room = { bytes: 1024, free: 1024 ** 3 };
    await openFolders(studio, 'engine');
    const release = failAtOnce(studio, 'event-first');
    typeAndLeave('models', 'F:\\New');
    await choiceOpen();
    pressButton('folder-move');
    await notesHave('models', COPY_FAILED);
    await release();
    // the late answer says «moving»: the row never goes back to the bar
    expect(find('[data-testid="folder-retry"]')).not.toBeNull();
    expect(find('[data-testid="folder-bar"]')).toBeNull();
  });

  it('shows the failure when the event comes after the answer', async () => {
    const studio = fakeFoldersStudio();
    studio.room = { bytes: 1024, free: 1024 ** 3 };
    await openFolders(studio, 'engine');
    const release = failAtOnce(studio, 'answer-first');
    typeAndLeave('models', 'F:\\New');
    await choiceOpen();
    pressButton('folder-move');
    await until(() => {
      expect(find('[data-testid="folder-bar"]')).not.toBeNull();
    });
    await release();
    await notesHave('models', COPY_FAILED);
    expect(find('[data-testid="folder-bar"]')).toBeNull();
  });
});
