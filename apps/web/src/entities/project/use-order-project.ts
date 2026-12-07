import { useStudioApi } from '../../shared/api/index.ts';
import { askOrder } from '../../shared/ui/index.ts';

import type { ProjectOrderInput } from '@onart/contracts';

/**
 * `projects.order` for the panel: a drop of a dragged project row, and the menu's «На початок» / «У кінець».
 * `(input, back)` places a project first or last in its section, or before / after another project of it, pinning or unpinning it when
 * `pinned` differs, and answers whether the studio took it (`askOrder`); `back` is the call that puts it where it was (the toast's
 * «Скасувати»). Call it in `setup`.
 */
export function useOrderProject(): (
  input: ProjectOrderInput,
  back?: ProjectOrderInput,
) => Promise<boolean> {
  const { client } = useStudioApi();
  return (input, back) =>
    askOrder(
      () => client.projects.order(input),
      back === undefined ? undefined : () => client.projects.order(back),
    );
}
