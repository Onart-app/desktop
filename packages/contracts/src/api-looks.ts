import { z } from 'zod';

import { base } from './api-base.ts';
import { MaterialIconSchema } from './workspace.ts';

/**
 * The `looks` group of the API: what the workspace look's picker needs beyond the project's own icons.
 */
export const looksProcedures = {
  /**
   * Every icon of Material Symbols (Rounded) the picker can offer, with the words it is found by: fetched from Google's icon
   * metadata on the first ask and kept in the studio's cache (refreshed after 30 days). The studio is offline: the kept list;
   * with none, `CONFLICT` (`details.reason`: `offline`). Any host.
   */
  materialIcons: base.output(z.array(MaterialIconSchema)),
};
