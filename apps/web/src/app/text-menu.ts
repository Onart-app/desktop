import { reactive } from 'vue';

import { w } from '../shared/i18n/index.ts';
import { shortcutKeys } from '../shared/lib/index.ts';

import type { MenuEntry } from '../shared/ui/index.ts';

/** Where the menu opens: the right click's point. */
interface MenuPoint {
  x: number;
  y: number;
}

/** A text field the menu works on: a textarea or a text input. */
export type TextField = HTMLTextAreaElement | HTMLInputElement;

/** The one text menu of the studio: open or not, where, on which field, and the selection it saw. */
export const textMenu = reactive<{
  open: boolean;
  point: MenuPoint;
  field: TextField | null;
  start: number;
  end: number;
}>({ open: false, point: { x: 0, y: 0 }, field: null, start: 0, end: 0 });

/** Opens the menu at `point` for `field`, keeping the selection the right click found. */
export function openTextMenu(field: TextField, point: MenuPoint): void {
  textMenu.field = field;
  textMenu.start = field.selectionStart ?? 0;
  textMenu.end = field.selectionEnd ?? 0;
  textMenu.point = point;
  textMenu.open = true;
}

/**
 * The rows a field's menu shows: with a selection «Вирізати»
 * and «Копіювати», then «Вставити», then «Виділити все»; what cannot work here is left out — no
 * cut or copy without a selection, no cut or paste in a read-only field.
 */
export function textMenuEntries(field: TextField, start: number, end: number): MenuEntry[] {
  const selected = end > start;
  const editable = !field.readOnly && !field.disabled;
  return [
    ...(selected && editable
      ? [
          {
            value: 'cut',
            label: w().web.app.textMenu.cut,
            icon: 'cut' as const,
            kbd: shortcutKeys('control.cut'),
          },
        ]
      : []),
    ...(selected
      ? [
          {
            value: 'copy',
            label: w().common.copy,
            icon: 'copy' as const,
            kbd: shortcutKeys('control.copy'),
          },
        ]
      : []),
    ...(editable
      ? [
          {
            value: 'paste',
            label: w().web.app.textMenu.paste,
            icon: 'paste' as const,
            kbd: shortcutKeys('control.paste'),
          },
        ]
      : []),
    {
      value: 'select-all',
      label: w().web.features.frameActions.rows.selectAll,
      icon: 'select-all' as const,
      kbd: shortcutKeys('control.select-all'),
    },
  ];
}

/** Puts `text` in place of `start…end` and tells `v-model`, as typing would. */
function replace(field: TextField, text: string, start: number, end: number): void {
  field.setRangeText(text, start, end, 'end');
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * Runs a row on the field with the selection the menu opened on: the field gets the focus and that
 * selection back first. The clipboard is the async Clipboard API: a page on the PC may use it; a phone
 * over plain http has none, and then copy, cut and paste do nothing (a touch keeps the system's menu anyway).
 */
export async function runTextAction(
  field: TextField,
  action: string,
  start: number,
  end: number,
): Promise<void> {
  field.focus();
  field.setSelectionRange(start, end);
  if (action === 'select-all') {
    field.select();
    return;
  }
  const clipboard = navigator.clipboard as Clipboard | undefined;
  if (clipboard === undefined) {
    return;
  }
  const selected = field.value.slice(start, end);
  if (action === 'copy') {
    await clipboard.writeText(selected);
  } else if (action === 'cut') {
    await clipboard.writeText(selected);
    replace(field, '', start, end);
  } else if (action === 'paste') {
    replace(field, await clipboard.readText(), start, end);
  }
}
