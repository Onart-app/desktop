// A picture made soft once, for a backdrop: blurred and dimmed into a small bitmap that a page can move, scale and clip every animation
// frame without ever blurring again.

/** The bitmap's size against the page's: a blurred picture holds no detail finer than its blur, so a half-size one is the same to the eye. */
const SCALE = 0.5;
/** The blur's reach in sigmas: past this a gaussian is gone, so the picture is drawn this far beyond the page and cropped. */
const REACH = 3;

/** How a picture is made soft. */
export interface SoftOptions {
  /** The page's size, px: the picture covers it. */
  readonly width: number;
  readonly height: number;
  /** The gaussian blur's radius, px of the page. */
  readonly blur: number;
  /** The channels' factor, 0 to 1. */
  readonly dim: number;
}

/** A picture decoded, ready to draw. */
export async function decodeImage(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

const toBlobUrl = (canvas: HTMLCanvasElement): Promise<string> =>
  new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob === null) {
        reject(new Error('the soft picture could not be drawn'));
      } else {
        resolve(URL.createObjectURL(blob));
      }
    });
  });

/**
 * `image` covering a `width` x `height` page, blurred by `blur` and dimmed by `dim`, as an address the page can draw (release it with
 * `URL.revokeObjectURL`). Drawn beyond the page by the blur's reach, so no dark rim shows at its edges.
 */
export async function softPicture(image: HTMLImageElement, options: SoftOptions): Promise<string> {
  const { width, height, blur, dim } = options;
  const sigma = blur * SCALE;
  // the blur fades at the canvas's own edge (it samples nothing past it), so it is drawn on a canvas larger by its reach and cropped
  const margin = Math.ceil(REACH * sigma);
  const wide = document.createElement('canvas');
  wide.width = Math.max(1, Math.round(width * SCALE)) + 2 * margin;
  wide.height = Math.max(1, Math.round(height * SCALE)) + 2 * margin;
  const context = wide.getContext('2d');
  if (context === null) {
    throw new Error('the soft picture could not be drawn');
  }
  const cover = Math.max(wide.width / image.naturalWidth, wide.height / image.naturalHeight);
  const w = image.naturalWidth * cover;
  const h = image.naturalHeight * cover;
  // a browser whose canvas cannot filter draws the picture sharp, under the shade: still a calm page, never a missing one
  context.filter = `blur(${String(sigma)}px) brightness(${String(dim)})`;
  context.drawImage(image, (wide.width - w) / 2, (wide.height - h) / 2, w, h);
  const canvas = document.createElement('canvas');
  canvas.width = wide.width - 2 * margin;
  canvas.height = wide.height - 2 * margin;
  canvas.getContext('2d')?.drawImage(wide, -margin, -margin);
  return toBlobUrl(canvas);
}
