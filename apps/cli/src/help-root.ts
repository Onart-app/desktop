import { SystemStatusSchema } from '@onart/contracts';

import { defaultModelOf, studioModels } from './models-command.ts';
import { ask, succeed, withStudio } from './studio-call.ts';

import type { CliEnvironment } from './environment.ts';
import type { SystemStatus } from '@onart/contracts';

/** How long the state line waits for the studio: help never hangs on a closed or busy one. */
const STATE_TIMEOUT_MS = 1000;

/** Layer 0 below the state line: what Onart does, by area, and where to ask next. The words are commands. */
const TABLE = `make      run, pp (upscale, cut out), size, jobs, wait, cancel, skip, sheet, pause, resume
gallery   frames, picks, post, import
library   workspace, project, collection, board, profile, preset
models    models, loras, llm, helpers
memory    memory, load, unload, free
window    window (what is on screen, open, highlight, fill the panel, undo)
prompt    prompt (the helper writes a prompt from a brief, or describes a frame)
settings  settings, prompts (the helper's instruction texts, to edit), cloud (spend)
app       up, down, restart, logs, report, status, disk, transfer, hardware, environment, update, https-check
any       api (every procedure), skill (the full guide, optional)

Next: onart <word> --help
`;

/** The state line a closed studio reads. */
const CLOSED = 'Closed: onart up.';

/** The queue in a few words: `queue empty`, `queue 1 running, 2 queued (paused)`. */
function queueWords(queue: SystemStatus['queue']): string {
  const busy = (queue.running === null ? 0 : 1) + queue.queued;
  if (busy === 0) {
    return `queue empty${queue.paused ? ' (paused)' : ''}`;
  }
  return `queue ${queue.running === null ? '' : '1 running, '}${String(queue.queued)} queued${queue.paused ? ' (paused)' : ''}`;
}

/** What the running studio is, in one sentence: `Running, engine ready, queue empty, default model qwen-image-2.1.` */
function stateSentence(status: SystemStatus, defaultModel: string | undefined): string {
  return `${[
    'Running',
    `engine ${status.engine.state}`,
    queueWords(status.queue),
    ...(status.maintenance ? ['on maintenance'] : []),
    ...(defaultModel === undefined ? [] : [`default model ${defaultModel}`]),
  ].join(', ')}.`;
}

/**
 * The studio's state for layer 0, at most a second: the running sentence, `Closed: onart up.` when nobody answers, and nothing when
 * the studio answers something this help cannot read (help never fails).
 */
export async function studioState(io: CliEnvironment): Promise<string> {
  let sentence = '';
  const outcome = await withStudio(
    io,
    STATE_TIMEOUT_MS,
    async (ctx) => {
      const [status, models] = await Promise.all([
        ask(ctx, 'system.status', SystemStatusSchema, (client, options) =>
          client.system.status(undefined, options),
        ),
        studioModels(ctx).catch(() => undefined),
      ]);
      sentence = stateSentence(status, models && defaultModelOf(models)?.id);
      return succeed({}, '');
    },
    { log: () => undefined },
  ).catch(() => undefined);
  if (outcome !== undefined && 'error' in outcome) {
    return outcome.error.code === 'STUDIO_UNREACHABLE' ? CLOSED : '';
  }
  return sentence;
}

/** Layer 0: what Onart is, the state in `state` (empty: none), the areas and where to ask next. At most 1 KB. */
export const rootText = (state: string): string =>
  `Onart: local image studio.${state === '' ? '' : ` ${state}`}\n\n${TABLE}`;
