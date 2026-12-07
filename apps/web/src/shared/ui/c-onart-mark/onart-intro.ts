import { createOnartIntro } from '../../lib/index.ts';
import { MASTER_PATHS } from './master-paths.ts';

/** The intro made over the master's paths: one for the whole SPA (the parse of the O is done once). */
export const ONART_INTRO = createOnartIntro(MASTER_PATHS);
