// The motion library: cubic-Bézier easing and the timelines that animate the Onart mark and the first run's cover, as pure functions of
// time, and the clock that plays them. The master's paths are the source of the shapes they draw.

export { createOnartIntro } from './onart-intro.ts';
export { coverPlace } from './cover-place.ts';
export type { CoverBox } from './cover-place.ts';
export { COVER_FADE, COVER_HOLD, coverFrame } from './cover-timeline.ts';
export type { CoverFrame } from './cover-timeline.ts';
export { usePlayClock } from './use-play-clock.ts';
