import { w } from '../shared/i18n/index.ts';
import { saveFailedSource } from '../shared/lib/index.ts';
import { showToast } from '../shared/ui/index.ts';

import type { ShellPushSource } from '../shared/lib/index.ts';

/**
 * What the app says about a broken save: the Electron shell watches the downloads of its window («Зберегти як…» of a
 * frame) and pushes a note when one ends interrupted, so the toast «Не вдалося зберегти» (and its `failed` row in «Сповіщення») tells the user the file is not there.
 * The user's own cancel of the save dialog pushes nothing. Outside the shell (a browser, the phone) the browser says it itself and
 * nothing is heard. `source` is the shell's push, unless a test brings its own; returns the function that stops listening.
 */
export function watchSaveFailures(
  source: ShellPushSource<void> | undefined = saveFailedSource(),
): () => void {
  return (
    source?.(() => {
      showToast({ text: w().web.features.frameActions.saveFailed, failed: true });
    }) ?? (() => undefined)
  );
}
