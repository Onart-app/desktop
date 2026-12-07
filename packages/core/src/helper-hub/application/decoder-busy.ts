import { servesName } from '@onart/contracts';

import { HELPER_KIND_TABLE } from '../domain/kinds.ts';

import type { InventoryPart } from '../../models/index.ts';
import type { PreviewDecoderInfo } from '@onart/contracts';

/** The folder the preview-decoder files lie in, below a model root, and its prefix in an inventory path. */
const DECODER_FOLDER = `${HELPER_KIND_TABLE['preview-decoder'].folder}/`;

/**
 * The keys of the preview-decoder files a running or queued generation may load. No job names a decoder: the engine takes the first file
 * of the decoder folder whose path starts with the name its model's latent format gives (`servesName`). So a job that previews sharp (`previewing`:
 * the decoder of each such job's model, as `previewDecoderOf` knows it) holds the files that serve its name; a model whose decoder is not
 * known yet (`undefined`: the engine finds its own) may take any decoder file, and one with no decoder (a `null` name) takes none. A delete
 * of a file among these refuses as it does for any file a job needs.
 */
export function decoderKeysInUse(
  part: Pick<InventoryPart, 'files'>,
  previewing: readonly (Pick<PreviewDecoderInfo, 'name'> | undefined)[],
): string[] {
  return part.files
    .filter(
      (file) =>
        file.kind === 'helper' &&
        file.path.startsWith(DECODER_FOLDER) &&
        previewing.some(
          (decoder) =>
            decoder === undefined || (decoder.name !== null && servesName(file.name, decoder.name)),
        ),
    )
    .map((file) => file.key);
}
