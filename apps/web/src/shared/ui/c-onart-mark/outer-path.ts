import { O_PATH } from './master-paths.ts';

/** The O's outer contour alone (the master's first closed sub-path, `viewBox 0 0 36 36`): the shape a picture grows in by, and a glow round it. */
export const O_OUTER_PATH: string = O_PATH.slice(0, O_PATH.indexOf('Z') + 1);
