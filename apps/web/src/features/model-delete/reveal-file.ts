import { showToast } from '../../shared/ui/index.ts';
import { refusedToast } from './delete-words.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { ModelRevealFileInput } from '@onart/contracts';

/**
 * «Показати в теці» of a model file of any local catalog: the studio opens Explorer with the file selected (`models.revealFile`; the PC's, and never an agent's).
 * `input` names the file as its catalog's delete does. A file that is not on disk any more is a toast; true when Explorer was asked.
 */
export function makeRevealFile(client: StudioClient) {
  return async (input: ModelRevealFileInput): Promise<boolean> => {
    try {
      await client.models.revealFile(input);
      return true;
    } catch (error) {
      showToast(refusedToast(error, null));
      return false;
    }
  };
}
