import { PROMPT_TEXT_KEYS } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { shippedTextOf } from './area-prompts.ts';
import { applyPromptsPatch } from './prompt-profiles.ts';
import { promptSetOf, promptTextsInForce } from './prompt-set.ts';
import { RELEASED_TEXT_HASHES, releasedHashOf } from './released-texts.ts';
import { NEUTRAL_WRITING } from './system-prompt.ts';

import type { PromptsSettings } from '@onart/contracts';

/** The note paragraph of the edit text as the two earlier builds shipped it, the one that named its language. */
const FORMER_EDIT_NOTES = {
  uk: `THE NOTE. Tell the user what you did in one short sentence in Ukrainian, at most twelve words, in your own words: «Змінив: <what changed>.» Never copy the instruction word for word, and never claim anything the prompt does not contain. No praise, no questions.`,
  en: `THE NOTE. Tell the user what you did in one short sentence in English, at most twelve words, in your own words: «Changed: <what changed>.» Never copy the instruction word for word, and never claim anything the prompt does not contain. No praise, no questions.`,
} as const;

/** The writing rules and the line per model family the earlier builds shipped, in the place of today's one method. */
const FORMER_WRITING = `HOW TO WRITE THE PROMPT
1. One paragraph in English, present tense, third person: an observer reporting what is in the finished frame, never "you", never an instruction. Translate the user's words, but copy any text that must appear inside the picture character for character, in its own script, in straight double quotes.
2. Say early what kind of picture it is (its style and medium), what it shows and where, then walk the frame: the background and the surface first, then the main subject and its place in the frame, then the details, using positions (in the foreground, in the centre, on the left side, in the upper-right corner).
3. People by what is visible: build, pose, gaze, expression, hair, skin tone, and each garment or the bare skin with its colour and material; age as a life stage or a decade (a woman in her twenties), never a number of years.
4. Colours with a modifier (deep navy, pale cream), materials and textures (weathered wood, coarse linen), small counts as words; objects by class, not by brand, unless the user named one. Text shown in the picture: where it sits, how it looks, and the exact string in quotes; never add text, signs, labels, clock faces or numbers the user did not ask for.
5. Say how the light falls: its source, direction, quality and shadows.
6. No quality boosters ("masterpiece", "8K", "highly detailed"), no camera-settings lists, no artist names the user did not give, no ratio, resolution or pixel count. What the user wants kept out of the picture goes into the negative prompt when there is one; the prompt describes only what is there.

FOR EACH MODEL. The MODEL line above names the model; where it is one of these, its line wins over the rules above.
- Qwen-Image: one long paragraph of about 200 to 400 words. Open with "The image is a <style> <photograph, illustration, painting, poster or render> of <subject>, <background and its palette>."; open about a third of the sentences with a position; one sentence on the light; close with a sentence beginning "The overall composition".
- FLUX.1 Dev: one short paragraph of plain declarative sentences; it follows the style of the wording. It takes no negative prompt, so describe only what is there.
- FLUX.1 Schnell: a short paragraph under 150 words, since it reads at most 256 tokens. It takes no negative prompt, so describe only what is there.
- SD 3.5 Large: one or two sentences of scene first (the kind of picture, the subject, the place), then the visible details; it reads text in quotes.
- SDXL Turbo: one sentence: the kind of picture, the subject and the place, then only what is visible. It takes no negative prompt.
- Z-Image Turbo: descriptive phrases and full sentences, concrete and visual; it draws English and Chinese text. It ignores a negative prompt, so describe only what is there.
- Anima: English Danbooru-style tags, sentences or both. Tags are lowercase and comma-separated, in this order: quality and meta tags, the year, the safety tag, the subject count (1girl, 2boys), the character, the series, then pose and scene; pure prose has at least two full sentences.`;

/** The picture rules the earlier builds shipped, where the MODEL line named the model: today's, then the former. */
const FORMER_PICTURE_RULES: readonly (readonly [string, string])[] = [
  [
    '3. When the MODEL line says the model edits a picture by an instruction and the message holds a base, write',
    '3. For a model that edits a picture by instruction (the MODEL line names an editing model), write',
  ],
  ['in the prompt itself.', `in the prompt itself unless the model's own rules say to.`],
];

/** The edit text an earlier build shipped, built from today's by swapping back the rewritten parts and its last paragraph for the former note. */
const formerEdit = (variant: keyof typeof FORMER_EDIT_NOTES): string => {
  const today = FORMER_PICTURE_RULES.reduce(
    (text, [now, then]) => text.replace(now, then),
    shippedTextOf('edit').replace(NEUTRAL_WRITING, FORMER_WRITING),
  );
  return `${today.slice(0, today.lastIndexOf('\n\nTHE NOTE.'))}\n\n${FORMER_EDIT_NOTES[variant]}`;
};

const stored = (
  profile: NonNullable<PromptsSettings['profiles']>['standard'],
): PromptsSettings => ({
  profiles: { standard: profile ?? {} },
});

describe('the table of released texts', () => {
  it('holds the hash of every text shipped now, so a changed text needs its new row before the gate passes', () => {
    for (const key of PROMPT_TEXT_KEYS) {
      expect(RELEASED_TEXT_HASHES[key], key).toContain(releasedHashOf(shippedTextOf(key)));
      expect(new Set(RELEASED_TEXT_HASHES[key]).size, key).toBe(RELEASED_TEXT_HASHES[key].length);
    }
  });

  it('holds the hash of both variants earlier builds shipped', () => {
    for (const variant of ['uk', 'en'] as const) {
      expect(RELEASED_TEXT_HASHES.edit).toContain(releasedHashOf(formerEdit(variant)));
    }
  });
});

describe('a stored text after an update', () => {
  it('is dropped on read when it equals a former release’s text, either variant, so the shipped text runs', () => {
    const prompts = stored({ edit: formerEdit('uk'), create: shippedTextOf('create') });
    expect(promptSetOf(prompts)).toEqual({});
    expect(promptTextsInForce(prompts).texts.edit).toEqual({
      text: shippedTextOf('edit'),
      source: 'shipped',
    });
    expect(promptSetOf(stored({ edit: formerEdit('en') }))).toEqual({});
  });

  it('is not stored when saved equal to the shipped text, and a stored former text leaves with the next change', () => {
    expect(
      applyPromptsPatch(undefined, { profiles: { standard: { edit: shippedTextOf('edit') } } }),
    ).toBeUndefined();
    expect(
      applyPromptsPatch(stored({ edit: formerEdit('uk') }), {
        profiles: { standard: { editPictures: false } },
      }),
    ).toEqual({ profiles: { standard: { editPictures: false } } });
  });

  it('stays exactly as the user wrote it when he changed it', () => {
    const own = `${formerEdit('uk')}\nMy own line.`;
    const prompts = stored({ edit: own });
    expect(promptSetOf(prompts)).toEqual({ edit: own });
    expect(promptTextsInForce(prompts).texts.edit).toEqual({ text: own, source: 'departure' });
    expect(
      applyPromptsPatch(prompts, { profiles: { standard: { editPictures: false } } })?.profiles
        ?.standard?.edit,
    ).toBe(own);
  });
});
