// The wallpapers: the studio's own frames, one WebP each beside this file, 864 px wide. A plain list (no bundler, no browser), so the
// installer's build reads the very same order the first-run window turns them in.

/**
 * The wallpapers by file name (without `.webp`), in the order they turn. The first is the still picture of reduced motion and of the
 * installer's banner. The evenly filled pictures come first, so the window opens on a full page; the thin or centred ones on dark
 * (the most of their border near black) come last, from the least dark to the darkest. Within each group light and dark, warm and cool
 * alternate.
 */
export const WALLS = [
  's546257649_v13', // dunes at dusk
  's546257649_v20', // liquid wave, violet and teal
  's546257649_v2', // silk folds
  's546257649_v28', // liquid metal rings
  's546257649_v4', // frosted shapes
  's546257649_v7', // chrome wave
  's1822999060_v18', // clay blobs
  's1822999060_v30', // gradient hills
  's1822999060_v26', // origami light
  's546257649_v11', // marbled paint
  's1822999060_v16', // holographic foil
  's1822999060_v25', // impasto
  's1822999060_v27', // nebula
  's546257649_v14', // glass rods
  's1822999060_v23', // film frames
  's1822999060_v9', // spectrum
  's1822999060_v29', // fibre optics
  's546257649_v12', // coral glow
  's1822999060_v19', // droplets
  's546257649_v22', // light trails
  's546257649_v15', // light ribbons
  's1822999060_v3', // particles
] as const;

/** One wallpaper's file name. */
export type Wall = (typeof WALLS)[number];
