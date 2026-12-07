import { w } from '../../shared/i18n/index.ts';
import { shortPath } from '../../shared/lib/index.ts';

/**
 * What the device may do with a workspace's place (`web-code.md`: rights follow the device, never the width): `dialog` is the
 * PC with the shell's folder dialog (the row opens it, «Як усталено» works), `reset` a plain browser tab on the PC (the path is text,
 * «Як усталено» needs no dialog), `none` any other device, a phone: the PC's path means nothing there and nothing acts, so the row is not drawn.
 */
export type PlaceRights = 'dialog' | 'reset' | 'none';

/** How many characters the place's path may have where it is cut: the row also holds the folder icon, «Місце» and the square action. */
const PLACE_PATH_MAX = 24;

/** What the «Місце» row draws. */
export interface PlaceRowView {
  /** The path as the row shows it, cut in the middle. */
  path: string;
  /** The row is a button that opens the folder dialog. */
  dialog: boolean;
  /** The row's tooltip: the whole path and the note. */
  tip: string;
  /** The square «Як усталено» shows (the user's own place is set). */
  resetShown: boolean;
  /** Where the arrows find «Як усталено»: after the row's button when there is one. */
  resetIndex: number;
  /** How many controls the arrows walk in the row. */
  buttons: number;
}

/** The rights of a device: `loopback` is the studio opened from the PC itself, `bridge` the shell's folder dialog is there. */
export function placeRights(loopback: boolean, bridge: boolean): PlaceRights {
  return loopback ? (bridge ? 'dialog' : 'reset') : 'none';
}

/** The «Місце» row for the `place` in force, the device's `rights` and whether the user's own place is set; null on a device with no rights (no row). */
export function placeRowView(
  place: string,
  rights: PlaceRights,
  own: boolean,
): PlaceRowView | null {
  if (rights === 'none') {
    return null;
  }
  const dialog = rights === 'dialog';
  return {
    path: shortPath(place, PLACE_PATH_MAX),
    dialog,
    tip: `${place}\n${w().web.entities.workspace.look.placeNote}`,
    resetShown: own,
    resetIndex: dialog ? 1 : 0,
    buttons: (dialog ? 1 : 0) + (own ? 1 : 0),
  };
}
