import { AppError, pathPairFromWindows } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  A,
  B,
  MAIN_A,
  REQUEST,
  setupMove,
  SESSION,
  T1,
  frameOf,
  textOf,
} from '../../testing/move-world.ts';
import {
  MARKER,
  markedPicture,
  readableOn,
  sealedFilesOver,
  SESSION_THREAD,
  setupSession,
} from '../../testing/session-world.ts';
import { makeTurnSheet } from '../../threads/index.ts';
import { makeExportFrame } from './export-frame.ts';
import { makeGetFrame } from './get-frame.ts';
import { makeGetPreview } from './get-preview.ts';
import { movePair } from './move-pair.ts';
import { makeRevealFrame } from './reveal-frame.ts';

import type { ImageResizer } from './ports.ts';
import type { Asset, Frame, Turn } from '@onart/contracts';

/** A PNG with nothing in it but its signature and end: enough for the export to add its chunk to. */
const PNG = Uint8Array.of(
  ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  ...[0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82],
);

const text = (bytes: Uint8Array): string => new TextDecoder('latin1').decode(bytes);

describe('a picture saved into the anonymous session', () => {
  it('is one sealed container naming itself as image and sidecar', async () => {
    const w = setupSession();
    const picture = markedPicture();

    const frame = await w.save({ bytes: picture });

    expect(frame.files.image.win).toBe(frame.files.sidecar.win);
    expect(frame.files.image.win).toBe(`${SESSION.outputRoot.win}\\${frame.id}.png`);
    expect(readableOn(w.files.disk, MARKER)).toEqual([]);
    expect(await w.frameBytes.read(frame)).toEqual(picture);
    expect((await w.pictures.read(frame.files.image.win)).meta).toContain(MARKER);
  });

  it('is refused from an engine’s file, and a picture in memory is never filed plain in a normal project', async () => {
    const w = setupSession();

    await expect(w.save({ outputPath: 'E:\\engine\\out.png' })).rejects.toMatchObject({
      code: 'ENGINE_FAILED',
    });
    await expect(
      w.save({ bytes: markedPicture() }, { project: A, thread: MAIN_A }),
    ).rejects.toMatchObject({ code: 'INTERNAL' });
    expect(readableOn(w.files.disk, MARKER)).toEqual([]);
  });
});

describe('a picture imported into the anonymous session', () => {
  it('is sealed under the frame’s id, and an uploaded ref under its asset’s id: no name, hash or byte of either is readable', async () => {
    const w = setupSession();
    const photo = markedPicture('-frame');
    const ref = markedPicture('-ref');

    const imported = await w.importFrames({
      projectId: SESSION.id,
      author: 'user',
      files: [{ name: `${MARKER}.png`, bytes: photo }],
    });
    const asset = await w.uploadAsset({
      projectId: SESSION.id,
      name: `${MARKER}-ref.png`,
      bytes: ref,
    });

    const frame = imported.items.flatMap((item) => (item.kind === 'added' ? [item.frame] : []))[0];
    if (frame === undefined) {
      throw new Error('the import added no frame');
    }
    expect(frame.files.image.win).toBe(`${SESSION.outputRoot.win}\\${frame.id}.png`);
    expect(asset.path.win).toBe(`${SESSION.outputRoot.win}\\.onart\\refs\\${asset.id}`);
    expect(readableOn(w.files.disk, MARKER)).toEqual([]);
    expect([...w.files.disk.keys()].some((path) => path.includes(asset.sha256))).toBe(false);
    expect(await w.frameBytes.read(frame)).toEqual(photo);
    expect(await w.frameBytes.read(asset)).toEqual(ref);
  });
});

describe('the one reader of stored pictures', () => {
  it('opens a session picture from its container and reads a normal one as its file', async () => {
    const w = setupSession();
    const sealed = await w.save({ bytes: markedPicture() });
    await w.files.writeBytes('E:\\engine\\out.png', markedPicture('-plain'));
    const plain = await w.save(
      { outputPath: 'E:\\engine\\out.png' },
      { project: A, thread: MAIN_A },
    );

    expect(await w.frameBytes.read(sealed)).toEqual(markedPicture());
    expect(await w.frameBytes.read(plain)).toEqual(markedPicture('-plain'));
  });

  it('leaves a session picture shut once the key is forgotten', async () => {
    const w = setupSession();
    const sealed = await w.save({ bytes: markedPicture() });

    w.key.close();

    await expect(w.frameBytes.read(sealed)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'anonymous' },
    });
  });

  it('exports a session frame’s opened picture with the onart chunk, writing nothing', async () => {
    const w = setupSession();
    const sealed = await w.save({ bytes: PNG });
    const before = new Set(w.files.disk.keys());
    const exportFrame = makeExportFrame({
      getFrame: makeGetFrame({ frames: w.frames }),
      transcoder: w.transcoder,
      frameBytes: w.frameBytes,
    });

    const out = await exportFrame({ id: sealed.id, format: 'png' });

    expect(text(out.bytes)).toContain('iTXtonart\0');
    expect(out.bytes.length).toBeGreaterThan(PNG.length);
    expect(new Set(w.files.disk.keys())).toEqual(before);
  });
});

describe('the preview of a session frame', () => {
  it('is made once from the opened picture, kept sealed under previews, and answered as bytes each time', async () => {
    const w = setupSession();
    const frame = await w.save({ bytes: markedPicture() });
    const resizer: ImageResizer = {
      toWebp: () => Promise.reject(new Error('a session preview is never a plain file')),
    };
    const getPreview = makeGetPreview({
      getFrame: makeGetFrame({ frames: w.frames }),
      files: w.files,
      resizer,
      thumbsDir: 'E:\\data\\cache\\thumbs',
      session: { pictures: w.pictures, projects: w.projects, transcoder: w.transcoder },
    });

    const first = await getPreview({ id: frame.id, size: 256 });
    const second = await getPreview({ id: frame.id, size: 256 });

    expect(first.bytes && text(first.bytes)).toBe('webp:256');
    expect(second.bytes).toEqual(first.bytes);
    expect(w.transcoder.transcodes).toEqual([
      { source: markedPicture(), format: 'webp', longSide: 256 },
    ]);
    expect(
      w.files.disk.has(`${w.folders.previewsRoot(SESSION.workspaceId)}\\${frame.id}_256`),
    ).toBe(true);
    expect(readableOn(w.files.disk, 'webp:256')).toEqual([]);
    expect([...w.files.disk.keys()].filter((path) => path.includes('thumbs'))).toEqual([]);
  });
});

describe('a frame of the anonymous session in the frame actions', () => {
  const container = (n: number): string =>
    `${SESSION.outputRoot.win}\\frm_000000000${String(n)}.png`;
  const sessionFrame = (n: number): Frame =>
    frameOf(n, T1, {
      projectId: SESSION.id,
      files: {
        image: { win: container(n), wsl: '/x' },
        sidecar: { win: container(n), wsl: '/x' },
      },
    });

  /** The move world holding one sealed session frame and a sealed preview of it, on the world's own disk. */
  const setupSealed = async () => {
    const frame = sessionFrame(1);
    const w = setupMove([frame], { session: (disk) => sealedFilesOver(disk).pictures });
    if (w.session === undefined) {
      throw new Error('the world has its session');
    }
    const preview = `${w.session.previewsRoot(SESSION)}\\${frame.id}_256`;
    // the world lays a plain image and sidecar text at the row's paths: the container replaces them
    w.memory.disk.delete(container(1));
    await w.session.write(container(1), '{}', markedPicture());
    w.memory.disk.set(preview, { bytes: Uint8Array.of(1, 2, 3) });
    return { w, frame, preview, session: w.session };
  };

  it('is opened and written plain, with its sidecar, into the project it is kept in, and its sealed copies go', async () => {
    const { w, frame, preview } = await setupSealed();

    await w.moveFrames({ ids: [frame.id], projectId: A.id });

    const kept = w.repo.findById(frame.id);
    expect(kept?.projectId).toBe(A.id);
    expect(w.memory.disk.get(kept?.files.image.win ?? '')?.bytes).toEqual(markedPicture());
    expect(w.memory.disk.get(kept?.files.sidecar.win ?? '')?.text).toContain(frame.id);
    expect(w.memory.disk.has(container(1))).toBe(false);
    expect(w.memory.disk.has(preview)).toBe(false);
  });

  /** A kept frame whose turn, a sealed ref and a parent all belong to the session; `turn` shapes the session's turn. */
  const setupKept = async (turn: (ref: Asset['id']) => Turn) => {
    const { w, frame, session } = await setupSealed();
    const refPath = `${SESSION.outputRoot.win}\\.onart\\refs\\ast_ssssssssss`;
    const ref: Asset = {
      id: 'ast_ssssssssss',
      projectId: SESSION.id,
      sha256: 'a'.repeat(64),
      name: 'ref.png',
      format: 'png',
      width: 512,
      height: 512,
      path: pathPairFromWindows(refPath),
      createdAt: '2026-10-17T10:00:00.000Z',
    };
    w.assets.insert(ref);
    await session.write(refPath, '', markedPicture('ref'));
    const sessionTurn = turn(ref.id);
    w.turns.insert(sessionTurn);
    w.repo.insert(sessionFrame(2));
    w.repo.update({ ...frame, turnId: sessionTurn.id, parentId: sessionFrame(2).id });
    return { w, frame, ref };
  };
  const generateTurn = (ref: Asset['id']): Turn => ({
    kind: 'generate',
    id: 'trn_ssssssssss',
    projectId: SESSION.id,
    threadId: SESSION_THREAD.id,
    author: 'user',
    createdAt: '2026-10-17T10:00:00.000Z',
    request: { ...REQUEST, projectId: SESSION.id, threadId: SESSION_THREAD.id, refs: [ref] },
    jobIds: ['job_aaaaaaaaaa'],
  });

  it('is kept as if just generated: no job link, no parent left in the session, and its turn’s refs imported plain into the target', async () => {
    const { w, frame } = await setupKept(generateTurn);

    await w.moveFrames({ ids: [frame.id], projectId: B.id });

    const kept = w.repo.findById(frame.id);
    expect(kept).toMatchObject({ projectId: B.id, parentId: null });
    expect(kept?.origin === 'generated' ? kept.jobId : 'imported').toBeUndefined();
    const twin = w.turns.rows.find((turn) => turn.id === kept?.turnId);
    const imported = w.assets.rows.filter((asset) => asset.projectId === B.id);
    expect(imported).toHaveLength(1);
    expect(twin).toMatchObject({ kind: 'generate', projectId: B.id });
    expect(twin?.kind === 'generate' ? twin.request.refs : []).toEqual([imported[0]?.id]);
    expect(w.memory.disk.get(imported[0]?.path.win ?? '')?.bytes).toEqual(markedPicture('ref'));
    expect(JSON.stringify(textOf(w, kept?.files.sidecar.win ?? ''))).not.toContain('job_');
  });

  it('imports a frame used as its ref under no name of the session: the frame’s id does not reach the target’s rows', async () => {
    const { w, frame } = await setupKept((ref) => {
      const turn = generateTurn(ref);
      return turn.kind === 'generate'
        ? { ...turn, request: { ...turn.request, refs: [sessionFrame(2).id] } }
        : turn;
    });
    w.memory.disk.delete(container(2));
    await w.session?.write(container(2), '{}', markedPicture('frame ref'));

    await w.moveFrames({ ids: [frame.id], projectId: B.id });

    const [imported] = w.assets.rows.filter((asset) => asset.projectId === B.id);
    expect(w.memory.disk.get(imported?.path.win ?? '')?.bytes).toEqual(markedPicture('frame ref'));
    expect(JSON.stringify(imported)).not.toContain(sessionFrame(2).id);
  });

  it('imports no ref when its container cannot be opened: a refused keep leaves nothing of the session in the target', async () => {
    const { w, frame } = await setupKept(generateTurn);
    w.memory.disk.set(container(1), { bytes: Uint8Array.of(1, 2, 3) });

    await expect(w.moveFrames({ ids: [frame.id], projectId: B.id })).rejects.toMatchObject({
      code: 'INTERNAL',
    });

    expect(w.assets.rows.filter((asset) => asset.projectId === B.id)).toEqual([]);
    expect(readableOn(w.memory.disk, 'ref')).toEqual([]);
  });

  it('joins an import turn in the target when it came from a post-processing run: the run named its source in the session', async () => {
    const { w, frame } = await setupKept(() => ({
      kind: 'postprocess',
      id: 'trn_ssssssssss',
      projectId: SESSION.id,
      threadId: SESSION_THREAD.id,
      author: 'user',
      createdAt: '2026-10-17T10:00:00.000Z',
      request: { frameId: 'frm_0000000002', kind: 'upscale-2048' },
      jobIds: ['job_aaaaaaaaaa'],
    }));

    await w.moveFrames({ ids: [frame.id], projectId: B.id });

    const kept = w.repo.findById(frame.id);
    expect(w.turns.rows.find((turn) => turn.id === kept?.turnId)?.kind).toBe('import');
  });

  it('inserts its turn only after the frame’s row is written: a row that cannot be written leaves no empty turn in the target', async () => {
    const { w, frame } = await setupKept(generateTurn);
    w.repo.relocate = () => {
      throw new AppError('INTERNAL', 'the database is locked');
    };

    await expect(w.moveFrames({ ids: [frame.id], projectId: B.id })).rejects.toMatchObject({
      code: 'INTERNAL',
    });

    expect(w.turns.rows.filter((turn) => turn.projectId === B.id)).toEqual([]);
  });

  it('takes back the refs it imported when the keep fails: no plain ref of the session stays in the target', async () => {
    const { w, frame } = await setupKept(generateTurn);
    w.state.files = {
      ...w.memory,
      writeText: () => Promise.reject(new AppError('INTERNAL', 'the disk is full')),
    };

    await expect(w.moveFrames({ ids: [frame.id], projectId: B.id })).rejects.toMatchObject({
      code: 'INTERNAL',
    });

    expect(w.assets.rows.filter((asset) => asset.projectId === B.id)).toEqual([]);
    expect(readableOn(w.memory.disk, 'ref')).toEqual([]);
    expect(w.turns.rows.filter((turn) => turn.projectId === B.id)).toEqual([]);
  });

  it("leaves the user's own upload to the target alone when a failed keep takes its refs back", async () => {
    const { w, frame, ref } = await setupKept(generateTurn);
    const path = `${B.outputRoot.win}\\.onart\\refs\\lead.png`;
    const own: Asset = {
      ...ref,
      id: 'ast_llllllllll',
      projectId: B.id,
      sha256: 'b'.repeat(64),
      path: pathPairFromWindows(path),
    };
    w.memory.disk.set(path, { bytes: markedPicture('own') });
    w.state.files = {
      ...w.memory,
      inspectBytes: (bytes) => {
        // the upload lands while the keep is importing its ref
        if (w.assets.findById(own.id) === undefined) {
          w.assets.insert(own);
        }
        return w.memory.inspectBytes(bytes);
      },
      writeText: () => Promise.reject(new AppError('INTERNAL', 'the disk is full')),
    };

    await expect(w.moveFrames({ ids: [frame.id], projectId: B.id })).rejects.toMatchObject({
      code: 'INTERNAL',
    });

    expect(w.assets.rows.filter((asset) => asset.projectId === B.id)).toEqual([own]);
    expect(w.memory.disk.has(path)).toBe(true);
  });

  it('stays sealed in the session when the keep fails, with what it wrote removed', async () => {
    const { w, frame, session } = await setupSealed();
    w.state.files = {
      ...w.memory,
      writeText: () => Promise.reject(new AppError('INTERNAL', 'the disk is full')),
    };

    await expect(w.moveFrames({ ids: [frame.id], projectId: A.id })).rejects.toMatchObject({
      code: 'INTERNAL',
    });

    expect(w.repo.findById(frame.id)?.projectId).toBe(SESSION.id);
    expect((await session.read(container(1))).image).toEqual(markedPicture());
    expect(readableOn(w.memory.disk, MARKER)).toEqual([]);
  });

  it('loses its sealed previews with a purge, from the previews folder', async () => {
    const { w, frame, preview } = await setupSealed();

    await w.purgeFrames({ ids: [frame.id] });

    expect(w.memory.disk.has(container(1))).toBe(false);
    expect(w.memory.disk.has(preview)).toBe(false);
  });
});

describe('what has no file to show or move, for a frame of the anonymous session', () => {
  const anonymous = { code: 'CONFLICT', details: { reason: 'anonymous' } };

  it('is refused by reveal: Explorer shows nothing', async () => {
    const w = setupSession();
    const frame = await w.save({ bytes: markedPicture() });
    const revealed: string[] = [];
    const reveal = makeRevealFrame({
      getFrame: makeGetFrame({ frames: w.frames }),
      revealer: {
        reveal: (path) => {
          revealed.push(path);
          return Promise.resolve();
        },
      },
      projects: w.projects,
      workspaces: w.workspaces,
    });

    await expect(reveal({ id: frame.id })).rejects.toMatchObject(anonymous);
    expect(revealed).toEqual([]);
  });

  it('is refused by the contact sheet of its turn: the session lets no plain picture out', async () => {
    const w = setupSession();
    const frame = await w.save({ bytes: markedPicture() });
    w.turns.insert({
      kind: 'import',
      id: frame.turnId,
      projectId: SESSION.id,
      threadId: SESSION_THREAD.id,
      author: 'user',
      createdAt: frame.createdAt,
    });
    const composed: unknown[] = [];
    const sheet = makeTurnSheet({
      turns: w.turns,
      frames: w.frames,
      projects: w.projects,
      workspaces: w.workspaces,
      sheets: {
        compose: (request) => {
          composed.push(request);
          return Promise.resolve({ png: '', width: 1, height: 1 });
        },
      },
    });

    await expect(sheet({ id: frame.turnId })).rejects.toMatchObject(anonymous);
    expect(composed).toEqual([]);
  });

  it('is refused by a move by path: the container would land in a project as ciphertext', async () => {
    const w = setupSession();
    const frame = await w.save({ bytes: markedPicture() });
    const to = { image: 'E:\\alpha\\x.png', sidecar: 'E:\\alpha\\x.json' };
    let committed = false;

    await expect(
      movePair(w, { frame, to, next: frame }, () => {
        committed = true;
      }),
    ).rejects.toMatchObject(anonymous);

    expect(committed).toBe(false);
    expect(w.files.disk.has(frame.files.image.win)).toBe(true);
    expect(w.files.disk.has(to.image)).toBe(false);
  });
});
