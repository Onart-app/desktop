import { createHash } from 'node:crypto';

import { shippedTextOf } from './area-prompts.ts';

import type { PromptTextKey } from '@onart/contracts';

/** A text as it is stored: Windows line ends become `\n` and the ends are trimmed. */
export const tidy = (text: string): string => text.replaceAll('\r\n', '\n').trim();

/**
 * The sha256 of every text the studio has shipped, by key, in the order of the releases. A text a user stored that hashes to one of
 * these is a text left standard (`isReleasedText`): it is no departure, so the shipped text of the running build replaces it. The
 * table only grows: a change of a shipped text appends its new hash (the repo's test fails until it does) and keeps the old ones.
 * The hash is of the tidied text (Windows line ends as `\n`, the ends trimmed).
 */
export const RELEASED_TEXT_HASHES: Readonly<Record<PromptTextKey, readonly string[]>> = {
  create: [
    // the two variants earlier builds shipped: the note in Ukrainian, the note in English
    '67044a50373221527df418725d8406abe1daece053115e294313f72bdf79955a',
    '63f92bfcbeab5f100b1cc4f7caf6037bfe88ea8b7c6cd11e4c9a43a779c389b0',
    // one English text, the note's language named by the tail
    'd0c51cb802a5c52a4b61fab5666ad32183fe661b510475ff169390a1018277d1',
    // one general method for every model, no line per model
    '840f56ba32ee2c76bc9657e852ac2cdec4ac71dce39b0434a1a3fc05bea920ea',
  ],
  edit: [
    '63878d12433a7d7b5cad971871e1c5d1e7c98640ad6a80915e2a6289684dc414',
    'e10989b0292b325d987ce8006270b132efc1f479297fe55dbc467eb0602da828',
    '8246c39678262bb8b211ee930fd33e9e206277b886f6f4d7a4103bf86e1163d8',
    '31ab8d874f90c8e14e4a602d840739fdcdbd648642a3177a2634390cedc35f8a',
  ],
  describe: [
    'b5504b18778dce85f70727d4acf895b5750246ac5064c162350eb1b8e08fc4df',
    '205fb86e611a8825b2126efccfe5b204e7c148e25a799d2e93fa7bab32e99d27',
    'c64bd70ad81fe87ffecd8cda7f8de087d382525a96c1295577f22dc06ba229a1',
    '18cac5cc4c659eb52b3e60c2d4f1146e3a8f53d5a9df92c1badfa8e37394dcdc',
  ],
  area: [
    '8765d3115addc6545c8f9e47805577c8edf853ab97c8684e7e649391a14cb12f',
    '3f0ca6f1f8954297b841e55aa9baff0349bd78f31246212c2c5523c47fa335c2',
    'd96ea06bc6c2b421b1454c525b6d2822ae9390601f67bce9990e25fa9938b97c',
  ],
  remove: [
    '33fade0cc8e9c2c1c9fa66a440319bd574db544301a466dfbe8f4067dd068a44',
    '5e778ccc37e91a1af4cea805badd8f1e8ce6a606e76d2147b42250425a534408',
    '7e77fe643bcb4c37f06c6a527ce098a8faad22728ccf8f8d3068d2ef6ff99aa1',
  ],
  detail: [
    '704185be0e7ce19df3d1174c6f2321695471e150f5d2ef26bcb3468520f87427',
    'e8ac1bd2860690a4dbfa5dd4cd8de8bc39506d619802e658cc25d923bd729b48',
    'a3f24ff2074afd6d17c29b4fb78a60a57b41fdceab5551103095c850eb827358',
    'bf98dccea0cb2ed06f279fcbcdbca1f55958db6d3ec4d44ae4675ccccaab908a',
  ],
  areaRemove: ['25426d88545ee1580d8b5bd9f4dad24d7a674aa8915fd507c435829329763274'],
  areaFix: ['b8cd001f17ce8f338b39e6c7383337b256143098abc10b2d215db86cd55b5091'],
  areaDetail: ['7e4034349cf4c4d7b85a669f6b899316f2242195995dcbf540207021aae0d52f'],
};

/** The sha256 of a text as the table holds it: tidied, in hex. */
export const releasedHashOf = (text: string): string =>
  createHash('sha256').update(tidy(text)).digest('hex');

/** Whether a stored text under `key` is a shipped text of some release. */
const isReleasedText = (key: PromptTextKey, text: string): boolean =>
  RELEASED_TEXT_HASHES[key].includes(releasedHashOf(text));

/**
 * Whether a stored text under `key` is a text left standard: the running build's shipped text or any earlier release's. Such a text is
 * no departure (it is dropped on read and never kept), so the running build's shipped text runs; any other text is the user's own.
 */
export const isStandardText = (key: PromptTextKey, text: string): boolean =>
  tidy(text) === shippedTextOf(key) || isReleasedText(key, text);
