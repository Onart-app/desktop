import { installer } from '../../installer.ts';
import { downloads } from '../entities/downloads.ts';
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
      local: {
        name: 'On this PC',
        title: 'Generation on this PC',
        line: 'Two engines and two first models install once.',
      },
      servers: {
        name: 'Servers',
        title: 'Generation on servers',
        line: 'Each server connects on its own, by your key.',
      },
      agents: {
        name: 'Agents',
        title: 'Connect agents',
        line: 'Claude Code or another agent can generate in Onart.',
      },
    },
    engineNames: { comfy: 'ComfyUI', llama: downloads.llamaBuild },
    parts: {
      comfy: 'Engine for images',
      llama: 'Engine for the assistant',
      image: 'First model for images',
      assistant: 'Assistant for prompts',
    },
    starter: {
      downloading: (part: string | null): string =>
        part === null ? 'Downloading' : `Downloading: ${part}`,
    },
    install: (size: string): string => `Install · ${size}`,
    of: (done: string, all: string): string => `${done} of ${all}`,
    noFit: (size: string): string =>
      `Integrated graphics: needs an NVIDIA card with ${size} or more`,
    folder: {
      name: installer.folders.heavy,
      noRoom: (need: string): string => `Not enough room: needs ${need}`,
      readOnly: 'I cannot write to this folder',
      tooLong: 'The path is too long for the engine: choose a shorter one',
      busy: 'Installing into this folder',
      holds: 'Already installed here: move it in Settings, «App»',
    },
    imagesLine: 'Draw the frames: a service, by your key',
    assistantLine: 'The prompt assistant: a server with the OpenAI API',
    checking: 'Checking the key',
    agent: 'Agent',
    next: 'Next',
    skip: 'Skip this step',
    done: 'Done',
    dismiss: 'Do not show again',
    name: 'First setup',
    status: {
      done: 'done',
      skipped: 'skipped',
      pending: 'not done yet',
    },
  },
} satisfies Words<typeof ukSibling>;
