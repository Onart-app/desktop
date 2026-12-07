import { FrameSchema } from '@onart/contracts';

import { fakeId } from './fake-ids.ts';

import type { FakeGallery } from './fake-gallery.ts';
import type { Frame, TurnListEntry } from '@onart/contracts';

/** Counts the pictures made, from a range of its own so that their ids never meet the generated frames'. */
let serial = 100_000;

/**
 * A picture the user uploaded, as `frames.list` returns it: no model, prompt or seed, a stored `photo.jpg`,
 * the `upload` mark, 1920 × 1080. Override what the test cares about.
 */
export function fakeImported(overrides: Record<string, unknown> = {}): Frame {
  serial += 1;
  const name = `photo-${String(serial)}.jpg`;
  return FrameSchema.parse({
    id: fakeId('frm', serial),
    origin: 'imported',
    key: serial.toString(16).padStart(64, 'e'),
    imageSha256: serial.toString(16).padStart(64, 'e'),
    projectId: fakeId('prj', 1),
    threadId: fakeId('thr', 1),
    turnId: fakeId('trn', 1),
    author: 'user',
    mode: 'import',
    width: 1920,
    height: 1080,
    transparent: false,
    parentId: null,
    warnings: [],
    createdAt: '2026-10-18T10:00:00.000Z',
    files: {
      image: { win: `E:\\out\\${name}`, wsl: `/mnt/e/out/${name}` },
      sidecar: { win: 'E:\\out\\x.json', wsl: '/mnt/e/out/x.json' },
    },
    upload: { name, format: 'jpeg', bytes: 2_516_582 },
    status: 'active',
    ...overrides,
  });
}

/**
 * What the fake `frames.import` does:  a new imported frame per new file (the same name and size is the same bytes), an `import` turn for them, the frames
 * announced like the studio does it (`turn.created`, then `frame.created` for each).
 */
function importFiles(
  gallery: FakeGallery,
  send: (type: string, data: unknown) => void,
  input: { projectId: string; files: File[] },
  turnId: string,
) {
  const added: Frame[] = [];
  const items = input.files.map((file) => {
    const refusal = gallery.importRefusals[file.name];
    if (refusal !== undefined) {
      return { kind: 'refused' as const, name: file.name, reason: refusal };
    }
    const key = `${file.name}|${String(file.size)}`;
    const existing = gallery.frames.find(
      (frame) =>
        frame.origin === 'imported' &&
        frame.projectId === input.projectId &&
        frame.status === 'active' &&
        frame.upload?.name === key,
    );
    if (existing !== undefined) {
      return { kind: 'existing' as const, name: file.name, frame: existing };
    }
    const frame = fakeImported({
      projectId: input.projectId,
      turnId,
      files: {
        image: { win: `E:\\out\\${file.name}`, wsl: `/mnt/e/out/${file.name}` },
        sidecar: { win: 'E:\\out\\x.json', wsl: '/mnt/e/out/x.json' },
      },
      // the fake keeps the "bytes" identity in the upload's name: `<name>|<size>`
      upload: { name: key, format: 'jpeg', bytes: Math.max(1, file.size) },
    });
    added.push(frame);
    return { kind: 'added' as const, name: file.name, frame };
  });
  if (added.length > 0) {
    gallery.turns.unshift({
      kind: 'import',
      upload: {
        id: turnId,
        kind: 'import',
        author: 'user',
        createdAt: added[0]?.createdAt ?? '',
        count: added.length,
      },
      frames: added.map((frame) => ({
        id: frame.id,
        status: 'active',
        comment: null,
        width: frame.width,
        height: frame.height,
      })),
    } as TurnListEntry);
    send('turn.created', { kind: 'import', id: turnId, projectId: input.projectId });
    for (const frame of added) {
      gallery.create(frame);
    }
  }
  return { turnId: added.length > 0 ? turnId : null, items: structuredClone(items) };
}

/** `frames.import` of the fake gallery: records the call, waits for `importHold`, then imports (see `importFiles`). */
export function importApi(gallery: FakeGallery, send: (type: string, data: unknown) => void) {
  return {
    import: async (input: { projectId: string; threadId?: string; files: File[] }) => {
      gallery.calls.import.push({
        projectId: input.projectId,
        ...(input.threadId === undefined ? {} : { threadId: input.threadId }),
        names: input.files.map((file) => file.name),
      });
      await gallery.importHold;
      return importFiles(gallery, send, input, fakeId('trn', 500 + gallery.calls.import.length));
    },
  };
}
