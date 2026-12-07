import { cParamsPanel } from '../widgets/c-params-panel.ts';
import { frame } from './frame.ts';

import type { modelFiles as ukSibling } from '../../../uk/web/entities/model-files.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/entities/model-files`. */
export const modelFiles = {
  needs: (size: string): string => `Needs ${size}`,
  nextTask: 'Applies from the next task',
  file: 'File',
  ownVariant: cParamsPanel.profile.custom,
  shadowed: (name: string): string => `${name}: damaged read-only copy`,
  // The refusals of a press on «Встановити» of a Hugging Face repo.
  stale: 'The repo has changed: open its page again',
  installedOther: 'Remove the installed file of this repo first',
  notRunnable: 'This file does not run',
  sentOf: (sent: string, total: string, refusal: string): string =>
    `Sent ${sent} of ${total}. ${refusal}`,
  roles: {
    diffusion: 'Model',
    checkpoint: 'Checkpoint',
    addon: 'Add-on',
  },
  damage: {
    size: 'size does not match',
    sha256: 'content does not match',
    unreadable: 'unreadable',
  },
  state: {
    queued: frame.job.state.queued,
    damaged: 'damaged',
    failed: 'failed',
    absent: 'file missing',
  },
} satisfies Words<typeof ukSibling>;
