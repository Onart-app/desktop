import { w } from '../i18n/index.ts';

/** An input's own name as plain words, for a knob the tree has no word for: `min_padding` reads «Min padding». */
const plainName = (name: string): string => {
  const words = name.replaceAll('_', ' ');
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
};

/**
 * The word the panel calls one of a model's own inputs by: a knob (`own` 'knob') by the tree's word, else its plain
 * name, or a named picture input (`own` 'image') by the tree's table; a repeat keeps its number (`guidance2`: «Напрямна 2»).
 */
export const knobWord = (name: string, own: 'knob' | 'image' = 'knob'): string => {
  const base = name.replace(/\d+$/, '');
  const common = w().common;
  const word = (own === 'image' ? common.imageInputs : common.knobs)[base] ?? plainName(base);
  return base === name ? word : `${word} ${name.slice(base.length)}`;
};
