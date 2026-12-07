import { vi } from 'vitest';

import { makeFakeStudio } from './fake-studio.ts';
import { frameFixture, importedFixture, modelInfoFixture } from './fixtures.ts';

import type { FakeStudio } from './fake-studio.ts';
import type { StudioClient } from '../shared/api/index.ts';
import type {
  Frame,
  FrameId,
  FramesCropInput,
  FramesCropResult,
  FramesOrderInput,
  ModelInfo,
} from '@onart/contracts';
import type { Mock } from 'vitest';

/** Three frames in gallery order. */
export const PREVIEW_IDS = ['frm_000000000a', 'frm_000000000b', 'frm_000000000c'] as FrameId[];
/** The first, second and third of `PREVIEW_IDS`. */
export const [A, B, C] = PREVIEW_IDS as [FrameId, FrameId, FrameId];

/** What `fakePreviewStudio` gives a test. */
export interface PreviewStudio {
  /** The client the preview is built on. */
  client: StudioClient;
  /** The fake studio under the client: its collections, their members and the calls made on them. */
  studio: FakeStudio;
  /** The frames `frames.get` answers; `frames.vote` changes them. */
  frames: Map<FrameId, Frame>;
  /** The inputs the studio received, by procedure; each is a spy that answers like the studio. */
  calls: {
    vote: Mock<
      (input: { ids: FrameId[]; vote: 'like' | 'dislike' | null }) => Promise<{ items: Frame[] }>
    >;
    /** `frames.favorite`: sets or clears the star on the frames. */
    favorite: Mock<(input: { ids: FrameId[]; favorite: boolean }) => Promise<{ items: Frame[] }>>;
    reveal: Mock<(input: { id: FrameId }) => Promise<unknown>>;
    trash: Mock<(input: { ids: FrameId[] }) => Promise<{ items: Frame[] }>>;
    restore: Mock<(input: { ids: FrameId[] }) => Promise<{ items: Frame[] }>>;
    /** `frames.order`: a block of frames put in a place of the gallery's own order. */
    order: Mock<(input: FramesOrderInput) => Promise<{ items: Frame[] }>>;
    /** `frames.purge`: what the studio would delete for good. */
    purge: Mock<
      (input: {
        ids?: FrameId[];
        all?: true;
        versionOnly?: true;
        active?: true;
      }) => Promise<{ purged: number; ids: FrameId[] }>
    >;
    /** `frames.comment`: the studio trims the text and keeps an empty one as no comment. */
    comment: Mock<(input: { id: FrameId; comment: string | null }) => Promise<Frame>>;
    /** `frames.crop`: the frame cut and the rectangle kept; the studio answers the new frame beside it, or the job that draws a margin. */
    crop: Mock<(input: FramesCropInput) => Promise<FramesCropResult>>;
    /** `assets.upload`: the area's mask file the viewer sent (the bytes are the file's). */
    upload: Mock<(input: { projectId: string; file: File }) => Promise<unknown>>;
    submit: Mock<(input: unknown) => Promise<unknown>>;
    run: Mock<(input: unknown) => Promise<unknown>>;
  };
}

/** The thread with no turn left: a frame's own record is the request that «Той самий кадр на іншій моделі» asks again. */
const NO_TURNS = { thread: { id: 'thr_0000000001' }, turns: [] };

const submitted = (cached: { jobId: string; frameId: FrameId }[] = []) => ({
  turnId: 'trn_0000000002',
  jobIds: ['job_0000000002'],
  cached,
  warnings: [],
});

/**
 * `frames.crop`: the frame the studio makes of `rect` of `source` (kept in `frames`, as the studio keeps it); a rectangle that passes the
 * picture's edges is a queued job that draws the margin.
 */
const cutOf = (
  source: Frame,
  rect: FramesCropInput['rect'],
  frames: Map<FrameId, Frame>,
): Promise<FramesCropResult> => {
  if (
    rect.left < 0 ||
    rect.top < 0 ||
    rect.left + rect.width > source.width ||
    rect.top + rect.height > source.height
  ) {
    return Promise.resolve({
      kind: 'job',
      jobId: 'job_00000000cc',
      size: { width: rect.width, height: rect.height },
      scaled: false,
    });
  }
  const child: Frame = {
    ...source,
    id: 'frm_00000000cc',
    mode: 'crop',
    parentId: source.id,
    width: rect.width,
    height: rect.height,
  };
  frames.set(child.id, child);
  return Promise.resolve({ kind: 'frame', frame: child });
};

/** `assets.upload`: the asset a mask file becomes. */
const uploaded = (input: { projectId: string; file: File }) =>
  Promise.resolve({
    id: 'ast_000000000a',
    projectId: input.projectId,
    sha256: 'c'.repeat(64),
    name: input.file.name,
    format: 'png',
    width: 64,
    height: 64,
    path: { win: 'E:/out/mask.png', wsl: '/mnt/e/out/mask.png' },
    createdAt: '2026-10-17T10:00:00.000Z',
  });

/**
 * A fake studio that knows frames A, B and C and one model, and answers what the preview calls:
 * `frames.get | vote | favorite | comment | reveal | trash | restore | purge`, `models.list`, `generate.submit`, `postprocess.run`. `over` replaces
 * fields of every frame, `profiles` are the model's profile names, `cached` makes the job a cache hit
 * on frame C. With `imported` every frame is a picture the user uploaded (no model, prompt or seed).
 */
export function fakePreviewStudio(
  options: {
    profiles?: string[];
    cached?: boolean;
    over?: Record<string, unknown>;
    imported?: boolean;
    /** The model has a mode that repaints an area of the base (`inpaint`). */
    maskMode?: boolean;
    /** The installed models `models.list` answers; default: the Qwen fixture alone. */
    models?: ModelInfo[];
  } = {},
): PreviewStudio {
  const studio = makeFakeStudio();
  // the frames live in the studio's own project, so a restore finds their source among the projects
  const over = { projectId: studio.projects[0]?.id, ...options.over };
  const make = (id: FrameId): Frame =>
    options.imported === true ? importedFixture(id, over) : frameFixture(id, over);
  const frames = new Map(PREVIEW_IDS.map((id) => [id, make(id)]));
  /** `frames.vote | favorite`: the studio's answer, the frames with `patch` laid over what they were. */
  const patched = (ids: FrameId[], patch: Partial<Frame>): Promise<{ items: Frame[] }> =>
    Promise.resolve({
      items: ids.map((id) => {
        const next = { ...make(id), ...frames.get(id), ...patch } as Frame;
        frames.set(id, next);
        return next;
      }),
    });
  const calls: PreviewStudio['calls'] = {
    vote: vi.fn((input) => patched(input.ids, { vote: input.vote ?? undefined })),
    favorite: vi.fn((input) => patched(input.ids, { favorite: input.favorite })),
    comment: vi.fn((input) => {
      const text = input.comment?.trim() ?? '';
      const next = {
        ...make(input.id),
        ...frames.get(input.id),
        comment: text === '' ? null : text,
      };
      frames.set(input.id, next);
      return Promise.resolve(next);
    }),
    reveal: vi.fn(() => Promise.resolve({ path: { win: 'E:\\out', wsl: '/mnt/e/out' } })),
    // the studio remembers the status, so a read after a trash or a restore answers what the act made
    trash: vi.fn((input) => patched(input.ids, { status: 'trashed' })),
    restore: vi.fn((input) => patched(input.ids, { status: 'active' })),
    order: vi.fn(() => Promise.resolve({ items: [] })),
    crop: vi.fn((input) => cutOf(frames.get(input.id) ?? make(input.id), input.rect, frames)),
    purge: vi.fn((input) =>
      Promise.resolve({ purged: input.ids?.length ?? 0, ids: input.ids ?? [] }),
    ),
    submit: vi.fn(() =>
      Promise.resolve(submitted(options.cached ? [{ jobId: 'job_0000000002', frameId: C }] : [])),
    ),
    run: vi.fn(() => Promise.resolve(submitted())),
    upload: vi.fn(uploaded),
  };
  const installed = options.models ?? [modelInfoFixture(options.profiles, options.maskMode)];
  // oRPC mutations call a procedure with (input, options): the spies see the input only
  const client = {
    ...studio.client,
    frames: {
      ...studio.client.frames,
      get: ({ id }: { id: FrameId }) => Promise.resolve(structuredClone(frames.get(id))),
      vote: (input: { ids: FrameId[]; vote: 'like' | 'dislike' | null }) => calls.vote(input),
      favorite: (input: { ids: FrameId[]; favorite: boolean }) => calls.favorite(input),
      reveal: (input: { id: FrameId }) => calls.reveal(input),
      trash: (input: { ids: FrameId[] }) => calls.trash(input),
      restore: (input: { ids: FrameId[] }) => calls.restore(input),
      order: (input: FramesOrderInput) => calls.order(input),
      crop: (input: FramesCropInput) => calls.crop(input),
      purge: (input: { ids?: FrameId[]; all?: true; versionOnly?: true; active?: true }) =>
        calls.purge(input),
      comment: (input: { id: FrameId; comment: string | null }) => calls.comment(input),
    },
    models: { ...studio.client.models, list: () => Promise.resolve(installed) },
    threads: { ...studio.client.threads, get: () => Promise.resolve(NO_TURNS) },
    assets: {
      ...studio.client.assets,
      upload: (input: { projectId: string; file: File }) => calls.upload(input),
    },
    generate: { ...studio.client.generate, submit: (input: unknown) => calls.submit(input) },
    postprocess: { ...studio.client.postprocess, run: (input: unknown) => calls.run(input) },
  } as unknown as StudioClient;
  return { client, studio, frames, calls };
}
