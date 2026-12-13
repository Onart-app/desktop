import { common } from '../../common.ts';
import { count } from '../../../plural.ts';
import { project } from '../entities/project.ts';
import { cParamsPanel } from './c-params-panel.ts';

import type { cTopBar as ukSibling } from '../../../uk/web/widgets/c-top-bar.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/widgets/c-top-bar`. */
export const cTopBar = {
  history: {
    title: 'Action history',
    empty: 'No actions yet',
    applyTip: 'Discard the undone actions',
    rollBack: 'Roll back to this action',
    bringAll: 'Redo all',
    bringBack: 'Redo up to this action',
  },
  notifications: {
    title: 'Notifications',
    empty: 'No notifications yet',
  },
  updateTip: (version: string): string => `Version ${version} is available`,
  updating: 'Updating',
  updatingTip: 'Show how the update is going',
  moreEntries: {
    menu: 'Menu',
    keys: 'Show all keys',
    phone: 'Open on the phone',
  },
  keysWindow: 'Keys',
  phoneAddress: {
    pc: 'Address on the PC',
    others: 'Address for other devices',
  },
  memory: {
    settings: 'Memory settings',
    autoLoad: 'Load automatically',
    noData: (label: string): string => `${label} — no data`,
    loadCpu: 'Processor load',
    loadGpu: 'Graphics card load',
    open: (label: string): string => `Open “${label}”`,
    stale: (clock: string): string => `Data outdated | ${clock}`,
  },
  queue: {
    title: 'Queue',
    waiting: 'Queued',
    paused: 'Paused',
    waitingModel: 'Waiting for the model',
    waitingGpu: 'Waiting for the GPU',
    empty: 'The queue is empty',
    pausedQueue: 'Queue paused',
    clear: 'Clear the queue',
    resume: 'Resume the queue',
    pause: 'Pause the queue',
    pauseButton: 'Pause',
    resumeButton: 'Resume',
    now: 'Now',
    finished: common.done,
    progress: 'Queue progress',
    maintenance: 'Maintenance',
    cancelRequest: 'Cancel the request',
    lessFrames: cParamsPanel.fewer,
    moreFrames: cParamsPanel.more,
    framesInRequest: 'Frames in the request',
    promptCall: 'Prompt',
    errors: (n: number): string =>
      `${String(n)} ${count('en', n, { one: 'error', other: 'errors' })}`,
    total: (args: { done: number; frames: number }): string =>
      `${String(args.done)} of ${String(args.frames)} in all`,
  },
  llm: {
    releasing: 'unloading the model',
    loading: 'starting the model',
    describing: 'reading the frame',
  },
  downloads: {
    stopped: 'Stopped',
    setParts: (parts: number, of: number): string => `${String(parts)} of ${String(of)} parts`,
    stalled: 'stalled',
    empty: 'No downloads',
    loraFor: (args: { lora: string; model: string }): string => `${args.lora} for ${args.model}`,
    running: (files: string): string => `Downloading ${files}`,
    total: (percent: string): string => `${percent} in all`,
  },
  disk: {
    builds: (n: number): string =>
      `${String(n)} ${count('en', n, { one: 'build', other: 'builds' })}`,
    oldBuilds: 'Old engine builds and cache',
    trash: project.trash,
    oldest: (day: string): string => `oldest ${day}`,
    downloads: (size: string): string => `Downloads · ${size} more`,
    leaves: (size: string): string => `${size} will be left`,
    ofTotal: (used: string, total: string): string => `${used} of ${total}`,
    downloadsCount: (files: number, size: string): string => `${String(files)} · ${size} more`,
  },
} satisfies Words<typeof ukSibling>;
