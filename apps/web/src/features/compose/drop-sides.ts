import { refChipLabel } from './mode.ts';
import { w } from '../../shared/i18n/index.ts';

import type { IconName } from '../../shared/ui/index.ts';

/** One of the two places a single picture can go to while the model edits from a base: «База» or «Референс». */
export interface DropSide {
  key: 'base' | 'ref';
  icon: IconName;
  label: string;
}

/**
 * The two places of a single picture's drop: the references zone's two areas, and the viewer's «У референси» menu rows. Their words
 * and icons (the toggle's two modes) live here only.
 */
export const dropSides = (): readonly [DropSide, DropSide] => [
  { key: 'base', icon: 'edit', label: refChipLabel(0, true) },
  { key: 'ref', icon: 'ref-inspire', label: w().web.features.compose.chip.reference },
];
