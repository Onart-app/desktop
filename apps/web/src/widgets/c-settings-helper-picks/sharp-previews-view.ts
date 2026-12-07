import {
  autoDecoderWord,
  decoderGroups,
  findInCatalog,
  FIND_VALUE,
  nameOfFile,
} from '../../entities/helpers/index.ts';
import { FILE_STATE_WORDS } from '../../entities/model-files/index.ts';
import { w } from '../../shared/i18n/index.ts';

import type { HelperRow, ModelInfo, PreviewsSettingsPatch } from '@onart/contracts';
import type { DecoderGroup } from '../../entities/helpers/index.ts';
import type { MenuEntry } from '../../shared/ui/index.ts';

/** The menu value of the decoder cell's «Вимкнено» (the engine's rough built-in preview) and of its «Авто» (the decoder that fits). */
const DECODER_OFF = 'off';
const DECODER_AUTO = 'auto';

/** The prefix of a menu value that names a decoder file. */
const FILE = 'file:';

/** The words of the two fixed choices, by their menu values. */
const decoderWords = (): Readonly<Record<typeof DECODER_OFF | typeof DECODER_AUTO, string>> => ({
  [DECODER_OFF]: w().common.onOffWord(false),
  [DECODER_AUTO]: w().web.widgets.cSettingsHelperPicks.auto,
});

/** The stored choice: `previews.sharp` (off is «Вимкнено») and `previews.decoder` (absent is «Авто»). */
export interface DecoderPick {
  sharp: boolean;
  decoder: string | undefined;
}

/** What the decoder cell reads and offers. */
export interface DecoderCell {
  /** The menu: «Вимкнено», «Авто», the installed decoders and, while none is installed, the way to the catalog. */
  entries: MenuEntry[];
  /** The chosen row of the menu. */
  value: string;
  /** What the cell reads: the chosen row's word. */
  summary: string;
  /** The state of the picked file beside the label: «немає файлу» while the pick names a file that is not here. */
  note: string | undefined;
}

/** A file name as the setting and the folder spell it: a backslash is a slash, case is not told apart. */
const normal = (file: string): string => file.replaceAll('\\', '/').toLowerCase();

/**
 * The menu rows after «Вимкнено»: «Авто» (its hint names the installed decoder the chosen model takes, else the engine's own preview), a row per installed group,
 * the picked file's own row when it is not here, and, while no decoder is installed, the way to the catalog: nothing is offered for download.
 */
function choicesOf(
  groups: readonly DecoderGroup[],
  auto: string | undefined,
  stray: string | undefined,
): MenuEntry[] {
  return [
    { value: DECODER_OFF, label: decoderWords()[DECODER_OFF] },
    {
      value: DECODER_AUTO,
      label: decoderWords()[DECODER_AUTO],
      ...(auto === undefined ? {} : { meta: [auto] }),
    },
    ...groups.map((group): MenuEntry => ({
      value: `${FILE}${group.file}`,
      label: group.label,
      ...(group.fits === undefined ? {} : { meta: [group.fits] }),
    })),
    ...(stray === undefined
      ? []
      : [{ value: `${FILE}${stray}`, label: nameOfFile(stray), meta: [FILE_STATE_WORDS.absent] }]),
    ...(groups.length > 0
      ? []
      : [
          'sep' as const,
          { value: FIND_VALUE, label: findInCatalog(), icon: 'search' as const, action: true },
        ]),
  ];
}

/** The menu value of the stored choice: the switch off, «Авто» (no pick), or the pick's file (its group's first file while the group is here). */
function valueOf(pick: DecoderPick, held: DecoderGroup | undefined): string {
  if (!pick.sharp) {
    return DECODER_OFF;
  }
  return pick.decoder === undefined ? DECODER_AUTO : `${FILE}${held?.file ?? pick.decoder}`;
}

/**
 * The «Декодер превʼю» cell, the one place that lists its menu: «Вимкнено», «Авто» (its hint names the installed decoder the panel's chosen model takes, `model`; with none
 * installed the engine makes its own preview and no file is named), then one row per engine name the installed decoders (`rows`, the catalog's) serve, each saying which installed
 * models it fits. Nothing is offered for download. A picked file that is not here keeps its own row, marked.
 */
export function decoderCell(
  pick: DecoderPick,
  rows: readonly HelperRow[],
  model: Pick<ModelInfo, 'name' | 'previewDecoder'> | undefined,
): DecoderCell {
  const groups = decoderGroups(rows);
  const { decoder } = pick;
  const held =
    decoder === undefined
      ? undefined
      : groups.find((group) => group.files.some((file) => normal(file) === normal(decoder)));
  const stray = pick.sharp && held === undefined ? decoder : undefined;
  const value = valueOf(pick, held);
  const fixed = value === DECODER_OFF || value === DECODER_AUTO;
  return {
    entries: choicesOf(groups, autoDecoderWord(model, rows), stray),
    value,
    summary: fixed ? decoderWords()[value] : (held?.label ?? nameOfFile(decoder ?? '')),
    note: stray === undefined ? undefined : FILE_STATE_WORDS.absent,
  };
}

/** The settings a menu value stands for: «Вимкнено» turns the switch off, «Авто» turns it on and forgets the pick, a decoder turns it on and names the file; null for any other value. */
export function decoderPatch(value: string): PreviewsSettingsPatch | null {
  if (value === DECODER_OFF) {
    return { sharp: false };
  }
  if (value === DECODER_AUTO) {
    return { sharp: true, decoder: '' };
  }
  return value.startsWith(FILE) ? { sharp: true, decoder: value.slice(FILE.length) } : null;
}
