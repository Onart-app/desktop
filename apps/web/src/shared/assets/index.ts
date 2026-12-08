import { WALLS } from './wallpapers/walls.ts';

import type { Wall } from './wallpapers/walls.ts';

export { WALLS } from './wallpapers/walls.ts';

/** Every wallpaper's address, by file name, as the bundler serves it. */
const URLS = import.meta.glob<string>('./wallpapers/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});

/** The address of the wallpaper at `index` of {@link WALLS} (any index: it wraps). */
export function wallUrl(index: number): string {
  const name: Wall = WALLS[((index % WALLS.length) + WALLS.length) % WALLS.length] ?? WALLS[0];
  return URLS[`./wallpapers/${name}.webp`] ?? '';
}
