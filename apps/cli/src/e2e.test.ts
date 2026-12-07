import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { SPA_CLIENT_NAME } from '@onart/contracts';
import { createStudioClient } from './studio-client.ts';
import { gen } from './testing/fake-studio.ts';
import { spawnTestStudio } from './testing/test-studio.ts';

import type { TestStudio } from './testing/test-studio.ts';

/**
 * End to end without a GPU:the real server process (`main.ts` with the no-GPU probe: nvidia-smi never runs) with its stub engine,
 * driven through the CLI over HTTP — submit, wait, frames on disk, the cache, a ref imported
 * from a file, post-processing, pause, free and stop. ComfyUI is never started: only the
 * `stub` model is used.
 */
const PNG_SIGNATURE = '89504e470d0a1a0a';
/** Ukrainian text as data: it crosses a real process boundary (stdin) and the real server, which must keep it whole. */
const STDIN_PROMPT = 'шуба\n';
const NOTE = 'Два вовки.\nПерший — кращий.';
const COMMENT = 'крупніше, без шуму';

let testStudio: TestStudio;
let scratch: string;
let url: string;

beforeAll(async () => {
  testStudio = spawnTestStudio('cli-e2e-');
  ({ scratch } = testStudio);
  url = await testStudio.listening;
  // What the launcher records: the CLI finds the port here when ONART_URL is unset.
  mkdirSync(join(scratch, 'data', 'run'), { recursive: true });
  writeFileSync(
    join(scratch, 'data', 'run', 'studio.pid'),
    JSON.stringify({
      pid: testStudio.child.pid,
      startedAt: new Date().toISOString(),
      exePath: process.execPath,
      port: Number(new URL(url).port),
    }),
  );
}, 40_000);

afterAll(async () => {
  await testStudio.stop(url);
});

/** Runs `onart` against the studio found through the PID file (no ONART_URL), like an agent would. */
const studio = (argv: string[], stdin?: string) =>
  gen(argv, {}, undefined, {
    dataDir: join(scratch, 'data'),
    ...(stdin === undefined ? {} : { readStdin: () => Promise.resolve(stdin) }),
  });

/** Asserts a call that must succeed, and shows the studio's own answer when it did not (INTERNAL, MODEL_NOT_LOADED under load). */
const succeeded = (run: {
  exitCode: number;
  json: Record<string, unknown>;
  stderr: string;
}): void => {
  expect(run.exitCode, `${JSON.stringify(run.json)} ${run.stderr}`).toBe(0);
};

interface FrameJson {
  id: `frm_${string}`;
  seed: number;
  width: number;
  height: number;
  files: { image: { win: string; wsl: string } };
}

const framesOf = (json: Record<string, unknown>): FrameJson[] => json.frames as FrameJson[];
const pngSignature = (file: string): string => readFileSync(file).subarray(0, 8).toString('hex');

// One scenario on one server: a test uses the project and frames the ones before it made, so a shuffled run keeps their order.
describe(
  'onart against the real server and the stub engine',
  { timeout: 60_000, shuffle: false },
  () => {
    const out = () => join(scratch, 'out');
    const RUN = ['run', '--project', 'e2e', '--model', 'stub', '--profile', 'tiny', '--wait'];

    it('finds the studio through the PID file and reports the engine stopped', async () => {
      const status = await studio(['status']);
      succeeded(status);
      const { json } = status;
      expect(json).toMatchObject({
        engine: { kind: 'comfy' },
        queue: { queued: 0 },
        gpu: null, // the no-GPU probe: the server never ran nvidia-smi
      });
    });

    it('registers a project, generates two seeds, and prints frames that exist on disk', async () => {
      const added = await studio(['project', 'add', 'e2e', '--root', out(), '--model', 'stub']);
      succeeded(added);

      const first = await studio([
        ...RUN,
        '--mode',
        'pattern',
        '--prompt',
        'a coin',
        '--seed',
        '1,2',
        '--thread',
        'coins',
      ]);
      succeeded(first);
      const frames = framesOf(first.json);
      expect(frames.map((frame) => frame.seed)).toEqual([1, 2]);
      for (const frame of frames) {
        expect(frame).toMatchObject({ width: 64, height: 64 });
        expect(existsSync(frame.files.image.win)).toBe(true);
        expect(pngSignature(frame.files.image.win)).toBe(PNG_SIGNATURE);
        expect(frame.files.image.wsl).toMatch(/^\/mnt\/[a-z]\//);
      }

      const again = await studio([
        ...RUN,
        '--mode',
        'pattern',
        '--prompt',
        'a coin',
        '--seed',
        '1,2',
        '--thread',
        'coins',
      ]);
      succeeded(again);
      expect((again.json.jobs as { state: string }[]).map((job) => job.state)).toEqual([
        'cached',
        'cached',
      ]);
      expect(framesOf(again.json).map((frame) => frame.id)).toEqual(
        frames.map((frame) => frame.id),
      );

      const forced = await studio([
        ...RUN,
        '--mode',
        'pattern',
        '--prompt',
        'a coin',
        '--seed',
        '1',
        '--thread',
        'coins',
        '--force',
      ]);
      succeeded(forced);
      const [made] = framesOf(forced.json);
      expect(made?.id).not.toBe(frames[0]?.id);
      expect(made?.files.image.win).toMatch(/_v2\.png$/);
    });

    it('takes a prompt from stdin and a reference or init image from a file path', async () => {
      const first = await studio(
        [...RUN, '--mode', 'pattern', '--prompt-file', '-', '--seed', '5'],
        STDIN_PROMPT,
      );
      succeeded(first);
      const [source] = framesOf(first.json);
      const file = source?.files.image.wsl ?? '';

      const remix = await studio([
        ...RUN,
        '--mode',
        'remix',
        '--prompt',
        'again',
        '--ref',
        file,
        '--seed',
        '6',
      ]);
      succeeded(remix);
      expect(framesOf(remix.json)[0]).toMatchObject({ width: 64, height: 64 });

      const tint = await studio([
        ...RUN,
        '--mode',
        'tint',
        '--prompt',
        'blue',
        '--init',
        source?.files.image.win ?? '',
        '--strength',
        '0.5',
        '--seed',
        '7',
      ]);
      succeeded(tint);
      expect(tint.json).toMatchObject({ jobs: [{ state: 'done' }] });
    });

    it('repaints an area of a frame in the mask mode found from --init and --mask: the base size, a version of its card, a mask of another size refused', async () => {
      const made = await studio([
        ...RUN,
        '--mode',
        'pattern',
        '--prompt',
        'a base',
        '--seed',
        '21',
      ]);
      const [base] = framesOf(made.json);
      const file = base?.files.image.win ?? '';
      // no --mode: the stub's mask mode is `patch`, so a name-based guess would not find it
      const patch = [...RUN, '--prompt', 'the middle', '--init', base?.id ?? ''];

      const patched = await studio([
        ...patch,
        '--mask',
        file,
        '--aspect',
        '16:9',
        '--as-version',
        '--seed',
        '22',
      ]);
      succeeded(patched);
      expect(framesOf(patched.json)[0]).toMatchObject({ width: 64, height: 64 });
      expect(JSON.stringify(patched.json.warnings)).toMatch(/aspect 16:9 was ignored/);

      const other = await studio([
        'run',
        '--project',
        'e2e',
        '--model',
        'stub',
        '--profile',
        'sketch',
        '--wait',
        '--mode',
        'pattern',
        '--prompt',
        'wide',
        '--seed',
        '23',
      ]);
      const [wide] = framesOf(other.json);
      const refused = await studio([
        ...patch,
        '--mask',
        wide?.files.image.win ?? '',
        '--seed',
        '24',
      ]);
      expect(refused.json).toMatchObject({
        error: { code: 'INVALID_INPUT', details: { reason: 'mask-size' } },
      });
    });

    it('post-processes a frame into a 2048 child and waits for it', async () => {
      const made = await studio([...RUN, '--mode', 'pattern', '--prompt', 'a seal', '--seed', '9']);
      const [source] = framesOf(made.json);
      const pp = await studio(['pp', '2048', source?.id ?? '', '--wait']);
      succeeded(pp);
      const [child] = framesOf(pp.json);
      expect(child).toMatchObject({ width: 2048, height: 2048 });
      expect(child?.files.image.win).toMatch(/_2048\.png$/);
    });

    it('refuses what the studio refuses, with exit 1 and its code', async () => {
      const mode = await studio([...RUN, '--mode', 'nope', '--prompt', 'x']);
      expect(mode.exitCode).toBe(1);
      expect(mode.json).toMatchObject({ error: { code: 'UNSUPPORTED_BY_MODEL' } });
      const project = await studio(['run', '--project', 'ghost', '--prompt', 'x']);
      expect(project.exitCode).toBe(1);
      expect(project.json).toMatchObject({ error: { code: 'NOT_FOUND' } });
      const job = await studio(['jobs', 'job_zzzzzzzzzz']);
      expect(job.exitCode).toBe(1);
      expect(job.json).toMatchObject({ error: { code: 'NOT_FOUND' } });
    });

    it('lists jobs, cancels nothing that finished, pauses, frees, stops and resumes', async () => {
      const jobs = await studio(['jobs', '--limit', '3']);
      expect((jobs.json.jobs as unknown[]).length).toBe(3);
      expect((await studio(['jobs', '--active'])).json).toEqual({ jobs: [] });
      const [latest] = jobs.json.jobs as { id: string }[];
      expect((await studio(['cancel', latest?.id ?? ''])).json).toEqual({ cancelled: [] });

      expect((await studio(['free'])).json).toEqual({ freed: ['stub'] });
      expect((await studio(['free'])).json).toEqual({ freed: [] });
      expect((await studio(['pause'])).json).toMatchObject({ paused: true });
      expect((await studio(['free', '--stop'])).json).toEqual({ stopped: ['stub'] });
      expect((await studio(['free', '--stop'])).json).toEqual({ stopped: [] });
      expect((await studio(['resume'])).json).toMatchObject({ paused: false });

      // A freed model is not in memory: an agent's plain submit is refused with the hint, then the load runs it.
      const refused = await studio([
        ...RUN,
        '--mode',
        'pattern',
        '--prompt',
        'a seal',
        '--seed',
        '10',
      ]);
      expect(refused.json).toMatchObject({ error: { code: 'MODEL_NOT_LOADED' } });
      expect(refused.exitCode).toBe(7);
      succeeded(await studio(['load', 'stub']));
      const after = await studio([
        ...RUN,
        '--mode',
        'pattern',
        '--prompt',
        'a seal',
        '--seed',
        '10',
      ]);
      succeeded(after);
    });

    it("shows an agent's turn and note in the feed, and gives its votes and comments to `onart picks` and `onart wait-picks`", async () => {
      const client = createStudioClient(url, SPA_CLIENT_NAME); // the user's own votes and comments
      // two requests of one seed each: the marks live on a card's main frame, and a request of several seeds is one card
      const wolf = (seed: string) =>
        studio([
          ...RUN,
          '--mode',
          'pattern',
          '--prompt',
          'a wolf',
          '--seed',
          seed,
          '--thread',
          'agentic',
          '--author',
          'agent:claude',
        ]);
      const run = await wolf('21');
      succeeded(run);
      const other = await wolf('22');
      succeeded(other);
      const first = framesOf(run.json)[0];
      const second = framesOf(other.json)[0];
      if (first === undefined || second === undefined) {
        throw new Error('the stub made no frames');
      }

      const post = await studio(
        [
          'post',
          '--project',
          'e2e',
          '--thread',
          'agentic',
          '--author',
          'agent:claude',
          '--message-file',
          '-',
          '--frame',
          first.id,
        ],
        NOTE,
      );
      succeeded(post);
      expect(post.json).toMatchObject({ about: other.json.turnId, frames: [{ id: first.id }] });

      const [project] = (await client.projects.list()).filter((one) => one.slug === 'e2e');
      const page = await client.turns.list({ projectId: project?.id ?? 'prj_zzzzzzzzzz' });
      const group = page.items.find((item) => 'turn' in item && item.turn.id === other.json.turnId);
      expect(group).toMatchObject({
        turn: { author: 'agent:claude' },
        notes: [
          {
            author: 'agent:claude',
            message: NOTE,
            frames: [{ id: first.id }],
          },
        ],
      });

      const before = await studio(['picks', '--project', 'e2e', '--thread', 'agentic']);
      expect(before.json).toMatchObject({ lastSeq: 0, changes: [], current: [] });

      // What the user does in the SPA.
      await client.frames.vote({ ids: [first.id], vote: 'like' });
      await client.frames.comment({ id: second.id, comment: COMMENT });

      const picks = await studio([
        'picks',
        '--project',
        'e2e',
        '--thread',
        'agentic',
        '--since',
        '0',
      ]);
      expect(picks.json).toMatchObject({
        lastSeq: 2,
        more: false,
        changes: [
          { seq: 1, action: 'like', author: 'user', frame: { id: first.id, vote: 'like' } },
          { seq: 2, action: 'comment', comment: COMMENT, frame: { id: second.id } },
        ],
      });
      const current = picks.json.current as {
        id: string;
        comment: string | null;
        path: { win: string; wsl: string };
      }[];
      expect(current.map((one) => [one.id, one.comment])).toEqual([
        [first.id, null],
        [second.id, COMMENT],
      ]);
      expect(current[0]?.path.wsl).toMatch(/^\/mnt\//);
      expect(pngSignature(current[0]?.path.win ?? '')).toBe(PNG_SIGNATURE);

      // The next change wakes `wait-picks` (--since 2); the agent's own vote would not.
      const waiting = studio([
        'wait-picks',
        '--project',
        'e2e',
        '--thread',
        'agentic',
        '--since',
        '2',
        '--settle',
        '100',
        '--wait-timeout',
        '20',
      ]);
      await new Promise((resolve) => setTimeout(resolve, 800));
      await client.frames.vote({ ids: [second.id], vote: 'dislike', author: 'agent:claude' });
      await client.frames.vote({ ids: [first.id], vote: null });
      const woke = await waiting;
      succeeded(woke);
      expect(woke.json).toMatchObject({
        lastSeq: 4,
        changes: [
          { seq: 3, author: 'agent:claude' },
          { seq: 4, action: 'clear', author: 'user' },
        ],
      });
    });
  },
);
