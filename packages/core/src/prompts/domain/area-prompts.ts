import { AREA_PROMPTS } from '@onart/contracts';

import { shippedPromptText } from './system-prompt.ts';

import type { AreaKind, AreaPromptKey, PromptTextKey } from '@onart/contracts';
import type { PromptTextOverrides } from './system-prompt.ts';

/**
 * The texts an area is drawn from when the request gives it none of its own, by the key «Промти» holds them under. They go to the
 * image model as its prompt, so they describe what the area should show and name no subject and no mark (the graph marks nothing): a
 * crop of balls must not grow faces.
 */
const SHIPPED: Readonly<Record<AreaPromptKey, string>> = {
  areaRemove:
    'An empty, clean continuation of the surrounding background: the same ground, surfaces, texture, perspective and light, with nothing standing on it.',
  areaFix:
    'Make it look right: keep what it shows, its shape, colours, light and style, and correct anything distorted or malformed.',
  areaDetail:
    'Sharp, clean and finely detailed, keeping exactly what it shows, its shape, colours and light.',
};

/** The text the studio ships for an area kind's default prompt. */
export const shippedAreaText = (kind: AreaKind): string => SHIPPED[AREA_PROMPTS[kind]];

const isAreaKey = (key: PromptTextKey): key is AreaPromptKey => Object.hasOwn(SHIPPED, key);

/** The text the studio ships under a key of the section: an assistant's mode text, or an area kind's default prompt. */
export const shippedTextOf = (key: PromptTextKey): string =>
  isAreaKey(key) ? SHIPPED[key] : shippedPromptText(key);

/** The default prompt of an area kind as it runs now: the user's text when there is one, else the shipped text. */
export const areaTextOf = (kind: AreaKind, texts?: PromptTextOverrides): string => {
  const own = texts?.[AREA_PROMPTS[kind]]?.trim() ?? '';
  return own === '' ? shippedAreaText(kind) : own;
};

/** The default prompt of every area kind as it runs now. */
export const areaTextsOf = (texts?: PromptTextOverrides): Record<AreaKind, string> => ({
  remove: areaTextOf('remove', texts),
  edit: areaTextOf('edit', texts),
  detail: areaTextOf('detail', texts),
});
