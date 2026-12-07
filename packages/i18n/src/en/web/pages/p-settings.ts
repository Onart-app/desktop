import { common } from '../../common.ts';
import { memory } from '../entities/memory.ts';
import { storage } from '../entities/storage.ts';

import type { pSettings as ukSibling } from '../../../uk/web/pages/p-settings.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/pages/p-settings`. */
export const pSettings = {
  title: 'Settings',
  sections: {
    app: 'App',
    network: 'Network',
    prompts: 'Prompts',
    disk: storage.title,
    credits: 'Credits',
  },
  firstRun: {
    steps: {
      engine: {
        name: memory.engine.title,
        title: "Let's get this PC ready",
        line: 'Two engines run on your graphics card; they are installed once.',
      },
      models: {
        name: common.models,
        title: 'First models',
        line: 'One draws, the other helps with prompts; every part comes together.',
      },
      agents: {
        name: 'Agents',
        title: 'Connect agents',
        line: 'Claude Code or another agent can generate in Onart.',
      },
    },
    starter: {
      imageFacts: ['Images', 'with VAE and text encoder'],
      assistantFacts: ['Assistant', 'helps with prompts'],
      installed: common.installed,
      replaced: 'The default model cannot run on this PC, so one that can is offered instead',
      downloading: (part: string | null): string =>
        part === null ? 'Downloading' : `Downloading: ${part}`,
    },
    next: 'Next',
    done: 'Done',
    dismiss: 'Do not show again',
    stepOf: (at: number, total: number, name: string): string =>
      `step ${String(at)} of ${String(total)}: ${name}`,
  },
} satisfies Words<typeof ukSibling>;
