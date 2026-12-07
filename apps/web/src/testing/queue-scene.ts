import { QueueStatusSchema } from '@onart/contracts';

import { fakeMemoryPart, STUB_PART } from './fake-memory.ts';
import { makeFakeQueue } from './fake-queue.ts';
import { fakeProject } from './fake-studio.ts';

import type { FakeQueue, QueuedTurn } from './fake-queue.ts';

/** A fake queue in the state the queue tests start from, with the turns that make it. */
export interface QueueScene {
  queue: FakeQueue;
  /** The open project, «Sandbox». */
  project: string;
  /** A second project, «Poster». */
  poster: string;
  /** The user's, «a fox in snow», three images: one runs at 42%, two wait; in the open project. */
  fox: QueuedTurn;
  /** The same priority, later: «a bird», waits for the GPU; in the open project. */
  bird: QueuedTurn;
  /** Claude, «a cat» (two lines), lower priority; in «Poster». */
  cat: QueuedTurn;
}

/**
 * Builds the scene: two projects, a ready stub engine with the `stub` model loaded and a GPU at
 * 6 of 12 GB, the PC's memory at 41 of 64 GB, and three turns — the fox (running and waiting), the bird (waiting for the GPU) and
 * Claude's cat in the other project. The queue status counts them, as the studio would.
 */
export function makeQueueScene(): QueueScene {
  const queue = makeFakeQueue();
  const { studio } = queue.gallery;
  const poster = fakeProject('poster', 'Poster');
  studio.projects.push(poster);
  const project = studio.projects[0]?.id ?? '';
  const fox = queue.addTurn({
    projectId: project,
    prompt: 'a fox in snow',
    states: ['running', 'queued', 'queued'],
    minute: 0,
  });
  const bird = queue.addTurn({
    projectId: project,
    prompt: 'a bird',
    states: ['waiting_gpu'],
    minute: 2,
  });
  const cat = queue.addTurn({
    projectId: poster.id,
    prompt: 'a cat\nsecond line',
    author: 'agent:claude',
    states: ['queued'],
    minute: 1,
  });
  const running = fox.jobs[0];
  if (running !== undefined) {
    running.progress = { phase: 'running', step: 21, steps: 50 };
  }
  studio.status = {
    ...studio.status,
    engine: { kind: 'stub', state: 'ready', model: 'stub' },
    queue: QueueStatusSchema.parse({
      paused: false,
      running: running?.id ?? null,
      queued: 3,
      waitingGpu: 1,
      llm: [],
      waitingModel: 0,
      // every job enters a spell: the running frame and the three waiting ones
      spell: { startedAt: '2026-10-18T10:00:00.000Z', total: 4, done: 0, failed: 0, cancelled: 0 },
      turns: [],
    }),
    gpu: { name: 'RTX 3080 Ti', totalMb: 12_288, freeMb: 6000, foreign: [] },
    // the PC's memory: 41,0 of 64 GB in use
    memory: { totalMb: 65_536, freeMb: 23_552 },
  };
  // the stub's diffusion part is held in VRAM: the memory window and the pill read it from `memory.status`
  queue.setMemory({
    parts: [
      fakeMemoryPart({
        key: STUB_PART,
        role: 'diffusion',
        name: 'Stub',
        state: 'loaded',
        place: 'vram',
        vramMb: 6900,
        sizeMb: 6900,
        sizeFrom: 'memory',
      }),
    ],
  });
  return { queue, project, poster: poster.id, fox, bird, cat };
}
