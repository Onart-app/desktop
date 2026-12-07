import { w } from '../../i18n/index.ts';

import type { MenuItem } from './menu-model.ts';

/** The name of another server in the language now, the one word for it everywhere: the «Асистент» menu's head row, the catalogs' head button, their server page and the assistant's status line. Read it inside a function. */
export const serverName = (): string => w().web.shared.ui.menu.otherServer;

/** The value of the «Інший сервер» row at the head of the «Асистент» menu (`serverRow`): what the menu's `action` reports when it is pressed. */
export const SERVER_ROW = '__server';

/** The head row of the «Асистент» menu: «Інший сервер» with a switch, `on` its state. */
export function serverRow(on: boolean): MenuItem {
  return { value: SERVER_ROW, label: serverName(), switch: on };
}
