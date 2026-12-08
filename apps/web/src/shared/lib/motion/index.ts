// The motion library: cubic-Bézier easing and the timelines that animate the Onart mark and its postcard, as pure functions of time, and the
// clock and the sway that play them. The master's paths are the source of the shapes they draw.

export { createOnartIntro } from './onart-intro.ts';
export { POSTCARD_HOLD, POSTCARD_MOVE, postcardFrame } from './postcard-timeline.ts';
export type { PostcardFrame } from './postcard-timeline.ts';
export { usePlayClock } from './use-play-clock.ts';
export { useSway } from './use-sway.ts';
export type { Sway } from './use-sway.ts';
