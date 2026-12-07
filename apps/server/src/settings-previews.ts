/**
 * The `previews` section of `config.json`: whether the live preview of a generation is sharp (made by the small
 * decoder) or the engine's plain one, and which decoder file the user picked. Pure: the settings store (`settings.ts`) calls it under
 * its one write path. Only departures are written: `sharp: false` is the default, and so is no pick («Авто»), so each removes its key
 * (and the section with it).
 */
import { servesName } from '@onart/contracts';

import { departuresFile } from './settings-departures.ts';

import type { PreviewMethod } from '@onart/infra';
import type { PreviewDecoderInfo, PreviewsSettings, PreviewsSettingsPatch } from '@onart/contracts';

/** What the previews section reads from a config: its raw `previews` section. */
export interface PreviewsView {
  previews?: PreviewsSettingsPatch | undefined;
}

/** The `previews` section in force: a switch the file does not name reads as off, a pick it does not name is absent («Авто»). */
export const previewsSettingsOf = (view: PreviewsView): PreviewsSettings => ({
  sharp: view.previews?.sharp ?? false,
  ...(view.previews?.decoder === undefined || view.previews.decoder === ''
    ? {}
    : { decoder: view.previews.decoder }),
});

/**
 * The method the engine asks for at a job's generation, from the switch, the user's decoder pick and what is known of the job's model
 * (`decoder`, as `models.list` says it): the plain one when the switch is off, when the model has no decoder, or when the pick is a file
 * its decoder name is not served by (a pick acts on its own family's models only); the small decoder otherwise. A model whose decoder is
 * not known yet (`undefined`) runs as under «Авто»: the engine finds its own decoder or falls back to the plain preview by itself.
 */
export const previewMethodOf = (
  view: PreviewsView,
  decoder?: Pick<PreviewDecoderInfo, 'name'>,
): PreviewMethod => {
  const { sharp, decoder: pick } = previewsSettingsOf(view);
  if (!sharp) {
    return 'latent2rgb';
  }
  if (decoder === undefined) {
    return 'taesd';
  }
  if (decoder.name === null) {
    return 'latent2rgb';
  }
  return pick === undefined || servesName(pick, decoder.name) ? 'taesd' : 'latent2rgb';
};

/**
 * The `previews` section of `config.json` after a change: the stored keys the patch does not name stay; `sharp: false` and an empty
 * `decoder` are left out; `undefined` when nothing is left, so the key goes. The result is validated by the config's own schema afterwards.
 */
export const previewsFile = (
  stored: unknown,
  patch: PreviewsSettingsPatch,
): Record<string, unknown> | undefined =>
  departuresFile(stored, patch, { sharp: false, decoder: '' });
