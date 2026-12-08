import { approxSize } from '../../shared/lib/index.ts';

/** The memory a model asks for as the fit facts word it: «≈ 4,4GB VRAM» (`needMb` is the estimate in MiB). */
export const formatNeed = (needMb: number): string => `${approxSize(needMb)} VRAM`;

/** Tokens in one «k» of a context: 8192 is «8k», 131072 is «128k». */
export const TOKENS_PER_K = 1024;

/**
 * A context length as the one word every place says: «8k» for 8192, «128k» for 131072, «256k» for 262144. The model card's limit
 * («до 256k контексту»), a row's chip and the server's cell all read it from here.
 */
export const contextWord = (tokens: number): string =>
  `${String(Math.round(tokens / TOKENS_PER_K))}k`;
