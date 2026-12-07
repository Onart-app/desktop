import { approxSize } from '../../shared/lib/index.ts';

/** The memory a model asks for as the fit facts word it: «≈ 4,4GB VRAM» (`needMb` is the estimate in MiB). */
export const formatNeed = (needMb: number): string => `${approxSize(needMb)} VRAM`;

/** A context length as a number of thousands: «8k» for 8192, «262k» for 262144 (the card says «до 262k контексту»). */
export const contextWord = (tokens: number): string => `${String(Math.floor(tokens / 1000))}k`;

/** A context length of the studio's own server as the cell words it: 4096 → «4k», 32768 → «32k», 262144 → «256k». */
export const optionWord = (tokens: number): string => `${String(Math.round(tokens / 1024))}k`;
