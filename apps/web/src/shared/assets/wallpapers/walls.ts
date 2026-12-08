// The wallpapers: the studio's own frames, one WebP each beside this file, 864 px wide. A plain list (no bundler, no browser), so the
// installer's build reads the very same order the first-run window turns them in.

/**
 * The wallpapers by file name (without `.webp`), in the order they turn: hues and lightness alternate, and the first is the still
 * picture of reduced motion and of the installer's banner.
 */
export const WALLS = [
  's546257649_v20', // liquid wave, violet and teal
  's1822999060_v21', // geode
  's546257649_v13', // dunes at dusk
  's1822999060_v29', // fibre optics
  's546257649_v2', // silk folds
  's546257649_v12', // coral glow
  's1822999060_v26', // origami light
  's546257649_v15', // light ribbons
  's546257649_v11', // marbled paint
  's1822999060_v30', // gradient hills
  's1822999060_v23', // film frames
  's1822999060_v18', // clay blobs
  's1822999060_v27', // nebula
  's546257649_v7', // chrome wave
  's1822999060_v9', // spectrum
  's546257649_v4', // frosted shapes
  's546257649_v28', // liquid metal rings
  's1822999060_v16', // holographic foil
  's546257649_v14', // glass rods
  's1822999060_v3', // particles
  's1822999060_v25', // impasto
  's546257649_v22', // light trails
  's1822999060_v19', // droplets
] as const;

/** One wallpaper's file name. */
export type Wall = (typeof WALLS)[number];
