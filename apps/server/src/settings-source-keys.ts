/**
 * The `sourceKeys` section of `config.json`: the key or token of each source that takes one (Hugging Face, Civitai). The text is stored
 * in plain text like the LLM's API key (a local studio) and never leaves the server: `settings.get` says only whether each is stored,
 * the Hugging Face client and the download chain read the text through {@link sourceKeyOf}. Pure: the settings store (`settings.ts`)
 * calls it under its one write path.
 */
import { AppError, isRecord, SOURCE_KEYS } from '@onart/contracts';

import type {
  SourceKeyName,
  SourceKeysFile,
  SourceKeysPatch,
  SourceKeysSettings,
} from '@onart/contracts';

/** What the section reads from a config: its raw `sourceKeys` section. */
export interface SourceKeysView {
  sourceKeys?: SourceKeysFile | undefined;
}

/** The stored text of a source's key, or `undefined` when none is stored. */
export const sourceKeyOf = (view: SourceKeysView, name: SourceKeyName): string | undefined =>
  view.sourceKeys?.[name];

/** Whether a source's key or token is stored, read from the config at each call (the catalogs' `keySet`: a change applies at the next one); the text itself never leaves this module's callers. */
export const keySetOf =
  (config: () => SourceKeysView) =>
  (name: SourceKeyName): boolean =>
    sourceKeyOf(config(), name) !== undefined;

/** What a source says of a key before it is stored: it takes it, it refuses it, or it could not be asked. */
export type SourceKeyCheck = (
  name: SourceKeyName,
  text: string,
) => Promise<'accepted' | 'refused' | 'unreachable'>;

/** The check the settings ask before a key is stored, bound once the Hugging Face client's wiring exists (`model-services.ts`). */
export interface SourceKeyCheckRef {
  current?: SourceKeyCheck | undefined;
}

/** The sources whose key is checked with the source before it is stored (Civitai's key is taken as it is until its own check exists). */
const CHECKED: readonly SourceKeyName[] = ['huggingface'];

/**
 * Asks the source about each new key the patch names (a forgotten one needs no check): a key the source refuses is not stored.
 * @throws AppError `INVALID_INPUT` (`details { key: 'sourceKeys.<name>', reason: 'refused' }`) when the source refuses it, `CONFLICT`
 * (`reason: 'offline'`) when it could not be asked. The key's text is in neither.
 */
export const refuseUncheckedKeys = async (
  patch: SourceKeysPatch | undefined,
  check: SourceKeyCheck | undefined,
): Promise<void> => {
  if (patch === undefined || check === undefined) {
    return;
  }
  for (const name of CHECKED) {
    const text = patch[name];
    if (text === undefined || text === '') {
      continue;
    }
    const verdict = await check(name, text);
    if (verdict === 'refused') {
      throw new AppError('INVALID_INPUT', `The source refused the ${name} key`, {
        details: { key: `sourceKeys.${name}`, reason: 'refused' },
      });
    }
    if (verdict === 'unreachable') {
      throw new AppError(
        'CONFLICT',
        `The ${name} key could not be checked: the source did not answer`,
        {
          details: { key: `sourceKeys.${name}`, reason: 'offline' },
        },
      );
    }
  }
};

/** Which keys are stored (`settings.get`); never their text. */
export const sourceKeysSettingsOf = (view: SourceKeysView): SourceKeysSettings => ({
  huggingfaceSet: sourceKeyOf(view, 'huggingface') !== undefined,
  civitaiSet: sourceKeyOf(view, 'civitai') !== undefined,
});

/**
 * The `sourceKeys` section of `config.json` after a change: the keys the patch does not name stay, a named key takes its text, and an empty
 * one is forgotten; `undefined` when none is left, so the section goes. The result is validated by the config's own schema afterwards.
 */
export const sourceKeysFile = (
  stored: unknown,
  patch: SourceKeysPatch,
): Record<string, string> | undefined => {
  const kept = isRecord(stored) ? stored : {};
  const next = Object.fromEntries(
    SOURCE_KEYS.flatMap((name) => {
      const text = patch[name] ?? kept[name];
      return typeof text === 'string' && text !== '' ? [[name, text]] : [];
    }),
  );
  return Object.keys(next).length === 0 ? undefined : next;
};
