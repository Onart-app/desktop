import { w } from '../i18n/index.ts';

const plural = () => w().web.shared.lib.plural;

/** A count of frames as the subject of a fact: «Кадр», «3 кадри». */
export const framesWord = (n: number): string => plural().framesWord(n);

/** A number of models as a status line counts them: «1 модель», «64 моделі», «15 моделей». */
export const modelCount = (n: number): string => plural().modelCount(n);

/** «Модель» for a number: the noun alone («моделей»), for a count line that builds its own number part. */
export const modelNoun = (n: number): string => plural().model(n);
