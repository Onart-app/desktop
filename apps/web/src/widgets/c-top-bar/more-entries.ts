import { w } from '../../shared/i18n/index.ts';
import { shortcutKeys } from '../../shared/lib/index.ts';

import type { IconName, MenuItem } from '../../shared/ui/index.ts';

/** What a row of the phone's menu sheet does: opens the shortcuts sheet or the phone's address and QR. */
export type MoreAction = 'keys' | 'qr';

/** One function of the bar as its icon button and its menu-sheet row both draw it: written here once, so they cannot drift apart. */
export interface MoreEntry extends MenuItem {
  value: MoreAction;
  icon: IconName;
}

/** The shortcuts sheet: the keyboard icon of the bar (`c-shortcuts-sheet`) and the sheet's row. */
export const KEYS_ENTRY: MoreEntry = {
  value: 'keys',
  get label() {
    return w().web.widgets.cTopBar.moreEntries.keys;
  },
  icon: 'keyboard',
  kbd: shortcutKeys('window.sheet'),
};

/** The phone's address and QR: the QR icon of the bar (`c-phone-qr`) and the sheet's row. */
export const QR_ENTRY: MoreEntry = {
  value: 'qr',
  get label() {
    return w().web.widgets.cTopBar.moreEntries.phone;
  },
  icon: 'qr-code',
};

/** What decides the phone layout's rows for the keys and the QR. */
export interface MoreInput {
  /** The page is open on the PC itself (`isLoopbackHost`): another device has no keyboard and no phone to open the studio on. */
  pc: boolean;
}

/**
 * The keys and QR rows of the phone layout's menu sheet, the same entries the PC bar's icons carry (label, icon, keycaps): both on the PC
 * itself (a narrow tab there is the phone layout), none on another device (the phone has no keyboard and no PC to open the studio on).
 */
export function moreEntries({ pc }: MoreInput): MoreEntry[] {
  return pc ? [KEYS_ENTRY, QR_ENTRY] : [];
}

/**
 * What a row of the phone's menu sheet does: the keys or the QR entry, or one of the widgets the phone's bar no longer draws (the memory, the disk window,
 * the downloads, the settings). The disk has ONE row, its window; the window's last row opens «Дисковий простір».
 */
export type SheetAction = MoreAction | 'memory' | 'disk' | 'downloads' | 'settings';
