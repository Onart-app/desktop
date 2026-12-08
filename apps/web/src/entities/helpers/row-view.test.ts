import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { KEY_WORDS } from '../../shared/lib/index.ts';
import { helperRow } from '../../testing/helper-row.ts';
import { helperCard } from './row-view.ts';

const ON_PC = { failures: {}, phone: false };

describe('the card of a helper model', () => {
  it('says ×scale and the licence word as tags and the crown as an icon, never as a word; the slot offers the download; one row gives one card', () => {
    const row = helperRow();
    const card = helperCard(row, ON_PC);
    expect(card.facts.map((fact) => fact.text)).toEqual([
      '×4',
      w().web.shared.lib.catalogQuery.licenses.no,
    ]);
    expect(card.marks.map((mark) => mark.icon)).toEqual(['recommended-file-filled']);
    expect(card.action).toBe('download');
    // a refetch that kept the row draws the same card again
    expect(helperCard(row, ON_PC)).toBe(card);
  });

  it('locks the download of a gated file while no token is stored, and leaves the button ordinary once it is', () => {
    const locked = helperCard(helperRow({ needsKey: 'huggingface', keyLocked: true }), ON_PC);
    expect([locked.action, locked.locked, locked.refused]).toEqual([
      'download',
      true,
      KEY_WORDS.huggingface.lock,
    ]);
    expect(helperCard(helperRow(), ON_PC).locked).toBeUndefined();
  });

  it('gives a row the engine cannot run its reason and no slot, a downloading one its percent, a phone no slot', () => {
    const unreadable = helperCard(
      helperRow({ crown: false, advised: false, reason: 'engine-unreadable', detail: 'srformer' }),
      ON_PC,
    );
    expect(unreadable.action).toBeNull();
    expect(unreadable.marks).toEqual([
      {
        icon: 'unbuilt',
        tone: 'quiet',
        label: w().web.entities.diffusion.row.unbuilt(
          w().web.entities.helpers.reasonWith(
            w().web.entities.helpers.reasons['engine-unreadable'],
            'srformer',
          ),
        ),
      },
    ]);

    const fetching = helperCard(
      helperRow({ state: { state: 'downloading', received: 1, total: 2, percent: 50 } }),
      ON_PC,
    );
    expect([fetching.word, fetching.action]).toEqual(['50%', 'cancel']);
    expect(helperCard(helperRow(), { failures: {}, phone: true }).action).toBeNull();
  });

  it('asks for no picture while the sources are out of reach, and again once they answer', () => {
    const row = helperRow({ thumb: `/hub/images/${'a'.repeat(32)}` });
    expect(helperCard(row, ON_PC).thumb).toContain(`/hub/images/${'a'.repeat(32)}`);
    expect(helperCard(row, { ...ON_PC, offline: true }).thumb).toBeUndefined();
    expect(helperCard(row, ON_PC).thumb).toContain(`/hub/images/${'a'.repeat(32)}`);
  });

  it('names the file a model of two files lacks while the other is here, and still offers the download', () => {
    const half = helperCard(
      helperRow({
        crown: false,
        advised: false,
        absent: ['vae'],
        companions: [
          {
            role: 'vae',
            folder: 'vae',
            file: 'seedvr2_vae.safetensors',
            bytes: 5,
            sha256: 'a'.repeat(64),
          },
        ],
      }),
      ON_PC,
    );
    expect(half.marks.map((mark) => mark.label)).toEqual([
      w().web.entities.helpers.row.absent('seedvr2_vae.safetensors'),
    ]);
    expect(half.action).toBe('download');
    // a row that lacks its own model file is simply not installed, though a file it shares is here
    const shared = helperCard(
      helperRow({ crown: false, advised: false, absent: ['diffusion'] }),
      ON_PC,
    );
    expect(shared.marks).toEqual([]);
  });
});

describe('what a model is for and what it fixes', () => {
  it('names at most two subjects and two fixes (all in the hover) as tags, and leaves out a tag with no word', () => {
    const card = helperCard(
      helperRow({
        tags: [
          'photo',
          'anime',
          'faces',
          'game-textures',
          'dds',
          'denoise',
          'jpeg',
          'compression-removal',
          'unlisted',
        ],
      }),
      ON_PC,
    );
    const subject = card.facts.find((fact) => fact.slot === 2);
    const { subjects, tasks, subjectHint } = w().web.entities.helpers;
    expect(subject?.text).toBe(`${subjects.photo}, ${subjects.anime}`);
    expect(subject?.hint).toBe(
      `${subjectHint}: ${subjects.photo}, ${subjects.anime}, ${subjects.faces}, ${subjects.textures}`,
    );
    expect(card.facts.find((fact) => fact.slot === 5)).toMatchObject({
      icon: 'fixes',
      text: `${tasks.noise}, ${tasks.compression}`,
    });
  });
});
