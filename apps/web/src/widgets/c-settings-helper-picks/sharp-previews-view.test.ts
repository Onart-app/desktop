import { describe, expect, it } from 'vitest';

import { FILE_STATE_WORDS } from '../../entities/model-files/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { decoderCell, decoderPatch } from './sharp-previews-view.ts';

import type { HelperRow } from '@onart/contracts';

/** An installed decoder row of the catalog: the file, its family's word and the installed models it fits. */
const decoder = (file: string, over: Partial<HelperRow> = {}): HelperRow => ({
  id: `preview-decoder:${file}`,
  kind: 'preview-decoder',
  name: file.replace(/(_decoder)?\.[a-z]+$/, ''),
  file,
  runner: 'previewer',
  tags: [],
  source: 'github',
  provider: 'github',
  state: { state: 'present', name: file },
  crown: false,
  advised: false,
  removable: false,
  fits: [],
  ...over,
});

const RUNNING_ON = { sharp: true, decoder: undefined };
const auto = w().web.widgets.cSettingsHelperPicks.auto;
const words = w().web.entities.helpers.decoder;
const rows = [
  decoder('taesdxl_decoder.pth', {
    family: 'SDXL',
    fits: [{ id: 'sdxl-base', name: 'SDXL Base' }],
  }),
  decoder('taesdxl_decoder.safetensors', {
    family: 'SDXL',
    fits: [{ id: 'sdxl-base', name: 'SDXL Base' }],
  }),
  decoder('taef1_decoder.pth', { family: 'FLUX' }),
  decoder('lighttaew2_1.safetensors', {
    family: 'Qwen-Image 2512, Anima',
    state: { state: 'missing' },
  }),
];

/** The rows of the menu as `label: meta`, the fixed ones and the decoders. */
const menuOf = (cell: ReturnType<typeof decoderCell>) =>
  cell.entries.flatMap((entry) =>
    typeof entry === 'string' || !('label' in entry)
      ? []
      : [`${entry.label}${entry.meta === undefined ? '' : `: ${String(entry.meta)}`}`],
  );

describe('decoderCell', () => {
  it('offers «Вимкнено», «Авто» naming the chosen model’s decoder, then a row per engine name the installed files serve, each with the models it fits', () => {
    const cell = decoderCell(RUNNING_ON, rows, {
      name: 'SDXL Base',
      previewDecoder: { name: 'taesdxl_decoder', from: 'engine' },
    });
    // the two SDXL files are one row; the decoder that is not here has none; a decoder fitting no installed model says its family
    expect(menuOf(cell)).toEqual([
      w().common.onOffWord(false),
      `${auto}: SDXL Base: taesdxl`,
      `taesdxl: ${words.fits('SDXL Base')}`,
      `taef1: ${words.fits('FLUX')}`,
    ]);
    expect(cell.value).toBe('auto');
    expect(cell.summary).toBe(auto);
  });

  it('says nothing of «Авто» for a model whose decoder is unknown, and names no file for one whose decoder is not installed', () => {
    expect(menuOf(decoderCell(RUNNING_ON, rows, { name: 'Fresh' }))[1]).toBe(auto);
    const missing = decoderCell(RUNNING_ON, rows, {
      name: 'Anima',
      previewDecoder: { name: 'lighttaew2_1', from: 'hint' },
    });
    expect(menuOf(missing)[1]).toBe(`${auto}: Anima: ${words.enginePreview}`);
  });

  it('reads the pick: a decoder of a group by the group, «Вимкнено» for the switch off, a file that is gone by its own marked row', () => {
    const pick = (sharp: boolean, file?: string) =>
      decoderCell({ sharp, decoder: file }, rows, undefined);
    // the other file of the group is the same row
    expect(pick(true, 'taesdxl_decoder.safetensors')).toMatchObject({
      value: 'file:taesdxl_decoder.pth',
      summary: 'taesdxl',
      note: undefined,
    });
    expect(pick(false, 'taef1_decoder.pth').value).toBe('off');
    const gone = pick(true, 'taesd3_decoder.pth');
    expect(gone).toMatchObject({ value: 'file:taesd3_decoder.pth', note: FILE_STATE_WORDS.absent });
  });

  it('writes «Авто» as the switch on with the pick forgotten, a decoder as the switch on with its file, «Вимкнено» as the switch off', () => {
    expect(decoderPatch('auto')).toEqual({ sharp: true, decoder: '' });
    expect(decoderPatch('file:taef1_decoder.pth')).toEqual({
      sharp: true,
      decoder: 'taef1_decoder.pth',
    });
    expect(decoderPatch('off')).toEqual({ sharp: false });
    expect(decoderPatch('download')).toBeNull();
  });

  it('offers nothing for download: with no decoder installed «Авто» names no file and the menu ends in the way to the catalog', () => {
    const cell = decoderCell(RUNNING_ON, [], {
      name: 'Anima',
      previewDecoder: { name: 'lighttaew2_1', from: 'hint' },
    });
    expect(menuOf(cell)).toEqual([
      w().common.onOffWord(false),
      `${auto}: Anima: ${words.enginePreview}`,
      w().web.entities.helpers.findInCatalog,
    ]);
    expect(cell.note).toBeUndefined();
  });
});
