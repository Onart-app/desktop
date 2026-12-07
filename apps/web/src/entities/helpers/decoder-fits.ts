import { HELPER_FOR_ANY, servesName } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';

import type { HelperRow, ModelInfo } from '@onart/contracts';

/** The popover's name of the decoders' fit facet (`for`). */
export const forLabel = (): string => w().web.entities.helpers.decoder.forLabel;

/** The words of the `for` facet's values: «Сумісні зі встановленими», then each installed image model by its name (an id this list does not know reads as itself). */
export const forWords = (
  models: readonly Pick<ModelInfo, 'id' | 'name'>[] | undefined,
): Readonly<Record<string, string>> => ({
  [HELPER_FOR_ANY]: w().web.entities.helpers.decoder.forAny,
  ...Object.fromEntries((models ?? []).map((model) => [model.id, model.name])),
});

/**
 * What a decoder row says of its fit, one line: «Для: Qwen-Image, FLUX Krea» (the installed image models it serves), else «Для: SDXL» (its
 * family's word); `undefined` for a row that is no decoder or one no engine name is known to want.
 */
export function decoderFits(row: HelperRow): string | undefined {
  if (row.kind !== 'preview-decoder') {
    return undefined;
  }
  const names = (row.fits ?? []).map((model) => model.name);
  const list = names.length > 0 ? names.join(', ') : row.family;
  return list === undefined ? undefined : w().web.entities.helpers.decoder.fits(list);
}

/** One row of the decoder cell's menu: the installed decoder files that serve the same engine name, as one choice. */
export interface DecoderGroup {
  /** The file a pick writes (the first of the group; any of them acts the same). */
  file: string;
  /** Every file of the group. */
  files: readonly string[];
  /** The group's name: the first file's row name. */
  label: string;
  /** What it fits, as the card says it. */
  fits: string | undefined;
}

/**
 * The installed decoders grouped by the engine name they serve: files of one family are one choice (a pick inside a group acts the same), a file no
 * family names stands alone. Only files that are here count; the order is the rows' (the studio's: the crown, then what is installed).
 */
export function decoderGroups(rows: readonly HelperRow[]): DecoderGroup[] {
  const here = rows.filter(
    (row) => row.kind === 'preview-decoder' && row.state.state === 'present',
  );
  const groups = Map.groupBy(here, (row) => row.family ?? row.file);
  return [...groups.values()].flatMap((members) => {
    const [first] = members;
    return first === undefined
      ? []
      : [
          {
            file: first.file,
            files: members.map((row) => row.file),
            label: first.name,
            fits: decoderFits(first),
          },
        ];
  });
}

/** The word for the installed decoder that serves the engine's `name`; with none installed, the engine's own preview (never a file that is not here). */
function servingWord(name: string, rows: readonly HelperRow[]): string {
  const installed = rows.find(
    (row) =>
      row.kind === 'preview-decoder' && row.state.state === 'present' && servesName(row.file, name),
  );
  return installed?.name ?? w().web.entities.helpers.decoder.enginePreview;
}

/** What «Авто» is for the panel's chosen model, said in its hint: «Qwen-Image 2.1: taeqi2_1», the installed decoder that serves its engine name, else the engine's own preview; nothing while the model's decoder is unknown. */
export function autoDecoderWord(
  model: Pick<ModelInfo, 'name' | 'previewDecoder'> | undefined,
  rows: readonly HelperRow[],
): string | undefined {
  const decoder = model?.previewDecoder;
  if (model === undefined || decoder === undefined) {
    return undefined;
  }
  return `${model.name}: ${decoder.name === null ? w().web.entities.helpers.decoder.noDecoder : servingWord(decoder.name, rows)}`;
}
