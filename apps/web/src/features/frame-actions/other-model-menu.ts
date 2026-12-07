import { refusedItem } from './act-refusal.ts';

import type { ModelId } from '@onart/contracts';
import type { MenuEntry } from '../../shared/ui/index.ts';

/** A model of the second menu of «Той самий кадр на іншій моделі»: its name, and when it cannot take the frame's request, why (the words of `refusedItem`). */
export interface OtherModelChoice {
  id: ModelId;
  name: string;
  reason?: { meta: string; line: string };
}

/** The rows of the second menu: a row per model, the one that cannot take the request disabled with its reason. */
export function otherModelEntries(choices: readonly OtherModelChoice[]): MenuEntry[] {
  return choices.map(({ id, name, reason }): MenuEntry => ({
    value: id,
    label: name,
    icon: 'models',
    ...(reason === undefined ? {} : refusedItem(reason)),
  }));
}
