import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { profileWord } from '../../shared/lib/index.ts';
import { frameFixture, importedFixture } from '../../testing/fixtures.ts';
import {
  byteSizeLabel,
  frameInfoRows,
  importedRows,
  imagesLabel,
  paramsJson,
  referencesView,
  sourceRows,
  splitFileName,
  timeLabel,
  authorLabel,
  shortTimeLabel,
} from './frame-info.ts';

import type { GeneratedFrame } from '@onart/contracts';

const sha = (digit: string): string => digit.repeat(64);

const files = {
  image: { win: 'E:\\out\\fox_qwen21_s4242.png', wsl: '/mnt/e/out/fox_qwen21_s4242.png' },
  sidecar: { win: 'E:\\out\\fox_qwen21_s4242.json', wsl: '/mnt/e/out/fox_qwen21_s4242.json' },
};

/** The shared frame fixture with the file name this test reads; `over` replaces fields. */
const frame = (over: Record<string, unknown> = {}): GeneratedFrame =>
  frameFixture('frm_0000000001', {
    files,
    negative: '',
    ...over,
  });

const row = (rows: ReturnType<typeof frameInfoRows>, key: string) => {
  const found = rows.find((one) => one.key === key);
  if (found === undefined) {
    throw new Error(`no row ${key}`);
  }
  return found;
};

describe('frameInfoRows', () => {
  it('lists the parameters in their order, each copying what it shows', () => {
    const rows = frameInfoRows(frame());
    expect(rows.map((one) => one.key)).toEqual([
      'model',
      'seed',
      'profile',
      'size',
      'steps',
      'cfg',
      'loras',
      'turn',
    ]);
    expect(row(rows, 'seed')).toMatchObject({ values: ['4242'], copy: '4242' });
    expect(row(rows, 'size')).toMatchObject({ values: ['1024 × 1536 px'], copy: '1024 × 1536 px' });
    expect(row(rows, 'cfg')).toMatchObject({ values: ['2,5'], copy: '2.5' });
    expect(row(rows, 'cfg').label).toBe(w().web.entities.frame.params.cfg);
    expect(row(rows, 'steps').values).toEqual(['25']);
  });

  it('reads the steps of a skipped frame as the steps done out of the steps its pass had', () => {
    const rows = frameInfoRows(frame({ stepsDone: 12, stepsTotal: 18 }));
    expect(row(rows, 'steps').values).toEqual([w().web.entities.frame.params.stepsDone(12, 18)]);
    expect(row(rows, 'steps').values[0]).toContain('12');
  });

  it('shows names where the model list gave them and copies the ids', () => {
    const rows = frameInfoRows(frame(), { model: 'Qwen-Image 2.1', profile: 'Стандарт' });
    expect(row(rows, 'model')).toMatchObject({
      values: ['Qwen-Image 2.1'],
      copy: 'qwen-image-2.1',
    });
    expect(row(rows, 'profile')).toMatchObject({
      values: [profileWord('standard')],
      copy: 'standard',
    });
  });

  it('reads «немає» and copies nothing for an empty value', () => {
    const rows = frameInfoRows(frame());
    expect(row(rows, 'loras')).toMatchObject({
      values: [w().web.widgets.cPreview.none],
      copy: null,
    });
  });

  it('stacks LoRAs by name and strength, and copies the list', () => {
    const rows = frameInfoRows(
      frame({
        loras: [
          { name: 'styles/ink.safetensors', sha256: sha('c'), strength: 0.8 },
          { name: 'fur.safetensors', sha256: sha('d'), strength: 1 },
        ],
      }),
    );
    expect(row(rows, 'loras')).toMatchObject({
      layout: 'stack',
      values: ['ink ×0.8', 'fur ×1'],
      copy: 'ink ×0.8\nfur ×1',
    });
  });

  it('names the mode of an edit of an area, and only that', () => {
    const plain = frameInfoRows(frame());
    expect(plain.map((one) => one.key)).not.toContain('mode');
    const edited = frameInfoRows(frame({ init: sha('a'), mask: sha('b'), mode: 'inpaint' }));
    expect(row(edited, 'mode')).toMatchObject({ values: [w().common.editArea], copy: 'inpaint' });
  });

  it('words a mask taken by a mode that takes no mask as a detail version, and one it takes as an area edit', () => {
    const inputs = { refs: null, init: true, size: 'init' as const };
    const modes = [
      { name: 'inpaint', label: 'Inpaint', inputs: { ...inputs, mask: true } },
      { name: 'restyle', label: 'Restyle', inputs: { ...inputs, mask: false } },
    ];
    const made = { init: sha('a'), mask: sha('b') };
    const detail = frameInfoRows(frame({ ...made, mode: 'restyle' }), { modes });
    expect(row(detail, 'mode')).toMatchObject({
      values: [w().common.detail],
      copy: 'restyle',
    });
    const edit = frameInfoRows(frame({ ...made, mode: 'inpaint' }), { modes });
    expect(row(edit, 'mode').values).toEqual([w().common.editArea]);
  });

  it('names no author for the studio’s own frames: the turn is the time alone', () => {
    const turn = row(frameInfoRows(frame({ author: 'user' })), 'turn');
    expect(turn.layout).toBe('inline');
    expect(turn.values).toHaveLength(1);
    expect(turn.values[0]).toMatch(/\d{2}:\d{2}/);
    expect(turn.copy).toBe(turn.values[0]);
  });

  it('writes an agent’s turn as «Агент» and time on one line, as the user’s', () => {
    const turn = row(frameInfoRows(frame({ author: 'agent:fern' })), 'turn');
    expect(turn.layout).toBe('inline');
    expect(turn.values[0]).toBe(w().web.entities.frame.agent);
    expect(turn.values).toHaveLength(2);
    expect(turn.values[1]).toMatch(/\d{2}:\d{2}/);
  });
});

describe('paramsJson', () => {
  it('gives the name, the path and every parameter, each under its own key', () => {
    const copied = JSON.parse(
      paramsJson(
        frame({
          style: 'ink wash',
          negative: 'blurry',
          loras: [{ name: 'style/ink.safetensors', sha256: sha('9'), strength: 0.75 }],
        }),
      ),
    ) as Record<string, unknown>;

    expect(Object.keys(copied).slice(0, 4)).toEqual(['name', 'path', 'id', 'prompt']);
    expect(copied).toMatchObject({
      name: 'fox_qwen21_s4242.png',
      path: 'E:\\out\\fox_qwen21_s4242.png',
      prompt: 'a fox in snow',
      style: 'ink wash',
      negative: 'blurry',
      model: 'qwen-image-2.1',
      profile: 'standard',
      width: 1024,
      height: 1536,
      seed: 4242,
      steps: 25,
      cfg: 2.5,
      loras: [{ name: 'style/ink.safetensors', strength: 0.75 }],
    });
  });

  it('keeps a procedure frame’s own size and puts the generation’s under source', () => {
    const origin = frame({ id: 'frm_0000000009', width: 344, height: 192 });
    const upscaled = frame({ mode: 'upscale-2048', width: 2048, height: 1143 });
    const copied = JSON.parse(paramsJson(upscaled, origin)) as Record<string, unknown>;
    expect(copied).toMatchObject({
      id: upscaled.id,
      width: 2048,
      height: 1143,
      source: { id: origin.id, width: 344, height: 192 },
    });
    expect(JSON.parse(paramsJson(origin))).not.toHaveProperty('source');
  });
});

describe('an uploaded picture’s info', () => {
  const photo = (over: Record<string, unknown> = {}) =>
    importedFixture('frm_0000000002', {
      files: {
        image: { win: 'E:\\out\\Photo 1.jpg', wsl: '/mnt/e/out/Photo 1.jpg' },
        sidecar: { win: 'E:\\out\\Photo 1.json', wsl: '/mnt/e/out/Photo 1.json' },
      },
      ...over,
    });

  it('lists the size, the byte size and the turn, each copying what it shows', () => {
    const rows = importedRows(photo());
    expect(rows.map((one) => one.key)).toEqual(['size', 'bytes', 'turn']);
    expect(row(rows, 'size')).toMatchObject({ values: ['1920 × 1080 px'], copy: '1920 × 1080 px' });
    expect(row(rows, 'bytes')).toMatchObject({
      label: w().web.widgets.cPreview.row.bytes,
      values: ['2,4MB'],
    });
    expect(row(rows, 'turn').values[0]).toBe(w().common.downloaded);
    expect(row(rows, 'turn').values).toHaveLength(2);
    // the short time fits the 196 px column beside the words, so the turn is one line with a divider
    expect(row(rows, 'turn').layout).toBe('inline');
    expect(row(rows, 'turn').values[1]).toMatch(/^\d{2}\.\d{2}, \d{2}:\d{2}$/);
    expect(row(rows, 'turn').copy).toBe(
      w().web.widgets.cPreview.row.uploadedAt(timeLabel('2026-10-18T14:20:00.000Z')),
    );
  });

  it('reads the byte size in KB below a megabyte and in MB from there', () => {
    expect(byteSizeLabel(982)).toBe('1KB');
    expect(byteSizeLabel(31 * 1024)).toBe('31KB');
    expect(byteSizeLabel(1)).toBe('1KB');
    expect(byteSizeLabel(0)).toBe('0KB');
    expect(byteSizeLabel(1024 ** 2 - 1)).toBe('1,0MB');
    expect(byteSizeLabel(1024 ** 2)).toBe('1,0MB');
    expect(byteSizeLabel(2_516_582)).toBe('2,4MB');
    expect(
      row(importedRows(photo({ upload: { name: 'a.jpg', format: 'jpeg', bytes: 982 } })), 'bytes')
        .values,
    ).toEqual(['1KB']);
  });

  it('splits a file name for a middle ellipsis: the last token and the extension stay', () => {
    expect(splitFileName('red-scarf_qwen21_sketch_2048.png')).toEqual({
      head: 'red-scarf_qwen21_sketch',
      tail: '_2048.png',
    });
    expect(splitFileName('IMG_2041.jpg')).toEqual({ head: 'IMG', tail: '_2041.jpg' });
    expect(splitFileName('photo.webp')).toEqual({ head: 'photo', tail: '.webp' });
    expect(splitFileName('noextension')).toEqual({ head: 'noextension', tail: '' });
    expect(splitFileName('.png')).toEqual({ head: '.png', tail: '' });
    expect(splitFileName('Café IMG_2041 près de la rivière.png')).toEqual({
      head: 'Café IMG_2041 près de la',
      tail: ' rivière.png',
    });
    expect(splitFileName('Photo 1.jpg')).toEqual({ head: 'Photo', tail: ' 1.jpg' });
  });

  it('leaves the byte size out of a child a procedure made, and reads its turn like any frame', () => {
    const child = photo({
      upload: undefined,
      mode: 'upscale-2048',
      parentId: 'frm_0000000001',
      author: 'agent:claude',
    });
    const rows = importedRows(child);
    expect(rows.map((one) => one.key)).toEqual(['size', 'turn']);
    expect(row(rows, 'turn').values[0]).toBe(w().web.entities.frame.agent);
    expect(row(rows, 'turn').layout).toBe('inline');
  });
});

describe('referencesView', () => {
  const P = 'frm_0000000001';
  const R = 'frm_0000000002';
  const row_ = w().web.widgets.cPreview.row;
  const reference = row_.reference;
  const purged = w().web.entities.frame.version.purged;

  it('is absent without references and without a parent', () => {
    expect(referencesView([], null)).toBeNull();
  });

  it('counts the references, with no picture for a hash or a file id', () => {
    const view = referencesView([R, sha('a'), 'ast_0000000001'], null);
    expect(view?.count).toBe(3);
    expect(view?.circles.map((circle) => circle.frameId)).toEqual([R, undefined, undefined]);
    expect(view?.circles.map((circle) => circle.parent)).toEqual([false, false, false]);
    expect(view?.circles[0]?.hint).toBe(`${reference} 1\n${row_.view}`);
    expect(view?.circles[1]?.hint).toBe(`${reference} 2`);
  });

  it('draws a file id by its asset, and a base asset of a frame with no parent as the base, which opens nothing', () => {
    const asset = 'ast_0000000001';
    const base = 'ast_0000000002';
    expect(referencesView([R, asset], null)?.circles.map((circle) => circle.assetId)).toEqual([
      undefined,
      asset,
    ]);
    const view = referencesView([asset], null, undefined, { baseAsset: base });
    expect(view?.circles.map((circle) => [circle.assetId, circle.parent])).toEqual([
      [base, true],
      [asset, false],
    ]);
    expect(view?.circles[0]?.hint).toBe(row_.base);
    // the base asset is also a reference: one circle, marked as the base
    expect(referencesView([asset], null, undefined, { baseAsset: asset })?.count).toBe(1);
    expect(referencesView([asset], P, undefined, { baseAsset: base })?.circles[0]?.frameId).toBe(P);
  });

  it('puts a parent that is not a reference first, named in its tooltip', () => {
    const view = referencesView([R], P, 'fox_s1.png');
    expect(view?.count).toBe(2);
    expect(view?.circles.map((circle) => circle.frameId)).toEqual([P, R]);
    expect(view?.circles[0]).toMatchObject({
      parent: true,
      hint: `${row_.base}\nfox_s1.png\n${row_.open}`,
    });
    expect(view?.circles[1]?.parent).toBe(false);
    expect(referencesView([R], P)?.circles[0]?.hint).toBe(`${row_.base}\n${row_.open}`);
  });

  it('counts a parent that is also a reference once, where the reference stands', () => {
    const view = referencesView([R, P], P, 'fox_s1.png');
    expect(view?.count).toBe(2);
    expect(view?.circles.map((circle) => circle.parent)).toEqual([false, true]);
    expect(view?.circles[1]?.hint).toBe(`${row_.base}\nfox_s1.png\n${row_.open}`);
  });

  it('says a press on a base that is a version of the same card makes it the main one, unless it is gone', () => {
    expect(referencesView([R], P, undefined, { baseMakesMain: true })?.circles[0]?.hint).toBe(
      `${row_.base}\n${w().web.entities.frame.version.makeMain}`,
    );
    expect(
      referencesView([R], P, undefined, { baseMakesMain: true, gone: new Set([P]) })?.circles[0]
        ?.hint,
    ).toBe(`${row_.base}\n${purged}`);
  });

  it('draws a frame in the trash or erased as gone: «Видалено» in the tooltip, in place of the action', () => {
    const view = referencesView([R, P], P, 'fox_s1.png', { gone: new Set([R, P]) });
    expect(view?.circles.map((circle) => circle.gone)).toEqual([true, true]);
    expect(view?.circles[0]?.hint).toBe(`${reference} 1\n${purged}`);
    expect(view?.circles[1]?.hint).toBe(`${row_.base}\nfox_s1.png\n${purged}`);
    expect(referencesView([R], P, undefined, { gone: new Set([P]) })?.circles[0]?.hint).toBe(
      `${row_.base}\n${purged}`,
    );
    expect(referencesView([R], null, undefined, { gone: new Set([P]) })?.circles[0]?.gone).toBe(
      false,
    );
  });
});

describe('the source of a frame whose project was deleted', () => {
  it('names it as the tile’s tooltip does, and is no row for any other frame', () => {
    const tombstone = frameFixture('frm_0000000003', {
      projectDeleted: true,
      projectName: 'Banner',
    });
    expect(sourceRows(tombstone)).toMatchObject([
      {
        label: w().web.widgets.cPreview.row.collection,
        values: [w().web.entities.frame.fromDeletedCollection('Banner')],
        copy: null,
      },
    ]);
    expect(sourceRows(frameFixture('frm_0000000004'))).toEqual([]);
  });
});

describe('author label', () => {
  it('names an agent and leaves the studio’s own user unnamed', () => {
    expect(authorLabel('user')).toBe('');
    expect(authorLabel('agent:fern')).toBe(w().web.entities.frame.agent);
  });

  it('keeps an unreadable time as it is', () => {
    expect(timeLabel('later')).toBe('later');
  });

  it('inflects «зображення»', () => {
    const image = w().web.shared.lib.plural.image;
    for (const count of [1, 3, 5, 11, 21]) {
      expect(imagesLabel(count)).toBe(`${String(count)} ${image(count)}`);
    }
  });
});

describe('short time label', () => {
  it('prints the short time as «18.10, 14:21» and keeps an unreadable one', () => {
    expect(shortTimeLabel('2026-10-18T14:21:00')).toBe('18.10, 14:21');
    expect(shortTimeLabel('later')).toBe('later');
  });
});
