/**
 * The studio the `projects.*` tests start: port 0, its own data dir under `.cache/tmp`, the
 * stub engine (and a fake ComfyUI) for real frames. `useProjectsWorld()` registers the hooks that make and remove the
 * folder and stop every studio a test started.
 */
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { SubmitResultSchema, TERMINAL_JOB_STATES } from '@onart/contracts';
import { beforeEach } from 'vitest';
import { waitFor } from '@onart/contracts/testing';

import { noGpu } from './no-gpu.ts';
import { engineSetup, onSide, worldHolder } from './studio-world.ts';

import type { RunningStudio, StudioAppOptions } from '../create-app.ts';
import type { Client } from './studio-world.ts';
import type { Frame, Project } from '@onart/contracts';

const TMP = tmpdir();

/** The name the first migration gives the main workspace: what a test of the real API reads back. */
export const SEEDED_MAIN_NAME = 'Основний';

const holder = worldHolder({ prefix: 'server-projects', parent: TMP });

/** The test's folder and data dir, and the studios it starts. */
export interface ProjectsWorld {
  /** The test's own folder (output roots go under it). */
  readonly base: string;
  /** The studio's data dir, `<base>\data`. */
  readonly dataDir: string;
  /** Starts a studio on the data dir (`stepMs` slows the stub engine; `extra` adds `createApp` doors, such as a revealer). */
  start: (
    stepMs?: number,
    extra?: StudioAppOptions,
  ) => Promise<{ studio: RunningStudio; client: Client }>;
  /** Stops every studio started so far (a restart on the same data dir follows). */
  stopAll: () => Promise<void>;
}

/** Registers the hooks and answers the world of the current test. */
export const useProjectsWorld = (): ProjectsWorld => {
  const kit = holder.use();
  const dataDir = (): string => join(kit.base(), 'data');
  beforeEach(() => {
    mkdirSync(dataDir());
  });
  return {
    get base() {
      return kit.base();
    },
    get dataDir() {
      return dataDir();
    },
    start: async (stepMs, extra = {}) => {
      const { studio, client } = await kit.start({
        dataDir: dataDir(),
        options: { engines: engineSetup({ stepMs }), gpu: noGpu, ...extra },
      });
      return { studio, client };
    },
    stopAll: kit.stopStudios,
  };
};

/** Waits for the `count` jobs of a turn to end, on whichever side the turn is (a window's list is its own side's). */
export const ended = (client: Client, turnId: Frame['turnId'], count: number): Promise<void> =>
  waitFor(async () => {
    // an agent's client has one side only: its two lists are the same jobs, counted once
    const jobs = new Map(
      [
        ...(await onSide(client, 'normal').jobs.list({ turnId })),
        ...(await onSide(client, 'session').jobs.list({ turnId })),
      ].map((job) => [job.id, job]),
    )
      .values()
      .toArray();
    return jobs.length === count && jobs.every((job) => TERMINAL_JOB_STATES.includes(job.state));
  }, 'the jobs of the turn to end');

/** A `tint` edit of `base` (the stub's img2img mode), a version of its card when `asVersion`, as `author`; answers its frame. */
export const edit = async (
  client: Client,
  project: Project,
  base: Frame,
  extra: { asVersion?: true; author?: `agent:${string}`; seed?: number } = {},
) => {
  const result = SubmitResultSchema.parse(
    await client.generate.submit({
      projectId: project.id,
      threadId: base.threadId,
      model: 'stub',
      mode: 'tint',
      prompt: 'a tinted coin',
      profile: 'sketch',
      init: base.id,
      seeds: [extra.seed ?? 77],
      ...(extra.asVersion === undefined ? {} : { asVersion: true }),
      ...(extra.author === undefined ? {} : { author: extra.author }),
    }),
  );
  await ended(client, result.turnId, 1);
  const { items } = await client.frames.list({ turnId: result.turnId });
  return { result, version: items[0] };
};

/**
 * Generates one stub frame per seed in the project's thread `coins` and answers them, oldest first. Each seed is a request of its
 * own, so each frame is a card of its own; with `oneRequest` the seeds are one request, which fills a single card.
 */
export const generate = async (
  client: Client,
  project: Project,
  seeds: number[],
  { oneRequest = false }: { oneRequest?: boolean } = {},
): Promise<Frame[]> => {
  const thread = await client.threads.ensure({ projectId: project.id, slug: 'coins' });
  const frames: Frame[] = [];
  for (const asked of oneRequest ? [seeds] : seeds.map((seed) => [seed])) {
    const result = SubmitResultSchema.parse(
      await client.generate.submit({
        projectId: project.id,
        threadId: thread.id,
        model: 'stub',
        mode: 'pattern',
        prompt: 'a coin',
        profile: 'sketch',
        aspect: '4:5',
        seeds: asked,
      }),
    );
    await ended(client, result.turnId, asked.length);
    frames.push(...(await client.frames.list({ turnId: result.turnId })).items.reverse());
  }
  return frames;
};
