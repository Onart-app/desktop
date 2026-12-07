import { AREA_CHANNELS } from './area-mask.ts';
import { addAreaConditioning, cloneSampling, COPY_AT } from './graph-detail.ts';
import {
  add,
  addSoftMask,
  keepPicture,
  pictureLink,
  refFor,
  useLatent,
  vaeLink,
} from './graph-recipe-kit.ts';
import { inputName } from './resolved-job.ts';

import type { AreaChannel } from './area-mask.ts';
import type { SamplingPath } from './graph-detail.ts';
import type { ComfyLink, Run } from './graph-recipe-kit.ts';
import type { DrawBox, ResolvedImage } from './resolved-job.ts';
import type { TemplateSlot } from './template-bindings.ts';

// The inpainting passes of the recipes: the area edit's (nodes 301–318, the template's own sampler) and the remove pass before it
// (numbered from REMOVE_FIRST, a copy of the sampler with a text of its own). Sibling-internal: `index.ts` does not export it.

/** Where the area edit's nodes are numbered from: 301…318. */
const FIX_FIRST = 300;
/** Where the remove pass's nodes are numbered from: above the last of the detail areas (400 + 64 × 100), laid out like an area's chain. */
const REMOVE_FIRST = 7000;

/** What a pass leaves: the pixels the VAE encoded and the base with the repaint laid in (RGBA), which the next pass or the output reads. */
export interface PassResult {
  readonly pixels: ComfyLink;
  readonly picture: ComfyLink;
}

/**
 * What the sampler repaints in and how its answer is brought back to the base: the pixels the VAE encodes, the noise mask on their
 * latent, and the source of the final paste (given the decode it reads).
 */
interface InpaintFrame {
  readonly pixels: ComfyLink;
  readonly noiseMask: ComfyLink;
  readonly pasted: (decode: ComfyLink) => ComfyLink;
  readonly resizeSource: boolean;
}

/**
 * A base past the model's limits (`draw.scaled`): the base is scaled to the box (`ImageScale`, no crop), and the decode is
 * stretched back over the base by the paste (`resize_source`).
 */
function scaledFrame(
  run: Run,
  first: number,
  at: { base: ComfyLink; draw: DrawBox; soft: ComfyLink },
): InpaintFrame {
  const { base, draw, soft } = at;
  const scaled = add(run, first + 2, 'ImageScale', {
    image: base,
    upscale_method: 'lanczos',
    width: draw.width,
    height: draw.height,
    crop: 'disabled',
  });
  return {
    pixels: refFor(scaled),
    noiseMask: soft,
    pasted: (decode) => decode,
    resizeSource: true,
  };
}

/**
 * A base off the grid (`draw`): the base is padded to the box at its place (`ImagePadForOutpaint`, no feather), the soft mask is
 * laid on a black image of the box at the same place (`EmptyImage`, `ImageCompositeMasked`, `ImageToMask`) as the noise
 * mask, and the decode is cut back to the base (`ImageCrop`) before the paste, so outside the mask the base returns pixel for
 * pixel and nothing is stretched.
 */
function boxedFrame(
  run: Run,
  first: number,
  at: { base: ComfyLink; init: ResolvedImage; draw: DrawBox },
  feathered: ComfyLink,
): InpaintFrame {
  const { base, init, draw } = at;
  const padded = add(run, first + 13, 'ImagePadForOutpaint', {
    image: base,
    left: draw.left,
    top: draw.top,
    right: draw.width - init.width - draw.left,
    bottom: draw.height - init.height - draw.top,
    feathering: 0,
  });
  const black = add(run, first + 14, 'EmptyImage', {
    width: draw.width,
    height: draw.height,
    batch_size: 1,
    color: 0,
  });
  const laid = add(run, first + 15, 'ImageCompositeMasked', {
    destination: refFor(black),
    source: feathered,
    x: draw.left,
    y: draw.top,
    resize_source: false,
  });
  const noiseMask = add(run, first + 16, 'ImageToMask', { image: refFor(laid), channel: 'red' });
  return {
    pixels: refFor(padded),
    noiseMask: refFor(noiseMask),
    pasted: (decode) =>
      refFor(
        add(run, first + 17, 'ImageCrop', {
          image: decode,
          width: init.width,
          height: init.height,
          x: draw.left,
          y: draw.top,
        }),
      ),
    resizeSource: false,
  };
}

/**
 * One inpainting pass (nodes `first + 1` to `first + 18`): the base (`LoadImage`, or the picture of the pass before) is encoded, its
 * latent carries the soft mask of the `channel` as a noise mask, and `sample` repaints it at a strength of 1. The size it is sampled at
 * is the job's draw box (`boxedFrame`, `scaledFrame`), the base itself when there is none. The decode is pasted back over the base
 * with its own alpha (`JoinImageWithAlpha` undoes `LoadImage`'s 1 − alpha) through the same soft mask (`ImageCompositeMasked`), so
 * outside the mask the base's RGB returns exactly, and its alpha too where it is opaque or fully transparent; a semi-transparent pixel
 * may lose one step in 255 per pass (the alpha is inverted twice in float32 and `SaveImage` truncates). The picture is the base's own
 * size.
 */
function inpaintPass(
  run: Run,
  at: {
    readonly init: ResolvedImage;
    readonly mask: ResolvedImage;
    readonly first: number;
    readonly channel: AreaChannel;
    /** The pass's name in its preview picture. */
    readonly pass: 'edit' | 'remove';
    /** The picture of the pass before; absent, the pass loads the init image. */
    readonly after?: ComfyLink | undefined;
    /** Points the sampler at the noised latent and answers the picture it decodes. */
    readonly sample: (noised: ComfyLink) => ComfyLink;
  },
): PassResult {
  const { init, mask, first } = at;
  let rgb: ComfyLink;
  let alpha: ComfyLink;
  if (at.after === undefined) {
    const loaded = add(run, first + 1, 'LoadImage', { image: inputName(init) });
    [rgb, alpha] = [refFor(loaded), [loaded, 1]];
  } else {
    const split = add(run, first + 18, 'SplitImageWithAlpha', { image: at.after });
    [rgb, alpha] = [refFor(split), [split, 1]];
  }
  const soft = addSoftMask(run, mask, {
    channel: at.channel,
    first: first + 4,
    radius: run.job.feather?.[at.pass],
  });
  const { draw } = run.job;
  let frame: InpaintFrame = {
    pixels: rgb,
    noiseMask: soft.mask,
    pasted: (decode) => decode,
    resizeSource: false,
  };
  if (draw?.scaled === true) {
    frame = scaledFrame(run, first, { base: rgb, draw, soft: soft.mask });
  } else if (draw !== undefined) {
    frame = boxedFrame(run, first, { base: rgb, init, draw }, soft.feathered);
  }
  const encoded = add(run, first + 3, 'VAEEncode', { pixels: frame.pixels, vae: vaeLink(run) });
  const noised = add(run, first + 10, 'SetLatentNoiseMask', {
    samples: refFor(encoded),
    mask: frame.noiseMask,
  });
  const decode = at.sample(refFor(noised));
  keepPicture(run, decode, { pass: at.pass, role: 'redraw' });
  const joined = add(run, first + 11, 'JoinImageWithAlpha', { image: rgb, alpha });
  const pasted = add(run, first + 12, 'ImageCompositeMasked', {
    destination: refFor(joined),
    source: frame.pasted(decode),
    x: 0,
    y: 0,
    resize_source: frame.resizeSource,
    mask: soft.mask,
  });
  return { pixels: frame.pixels, picture: refFor(pasted) };
}

/**
 * The area edit (nodes 301–318): an inpainting pass over the mask's red channel, sampled by the template's own sampler. It follows the
 * remove pass when `after` is that pass's picture. The picture is not yet the output's: the caller points the output at it.
 */
export function addFix(
  run: Run,
  at: {
    readonly init: ResolvedImage;
    readonly mask: ResolvedImage;
    readonly after?: ComfyLink | undefined;
  },
): PassResult {
  return inpaintPass(run, {
    ...at,
    first: FIX_FIRST,
    channel: AREA_CHANNELS.edit,
    pass: 'edit',
    sample: (noised) => {
      useLatent(run, noised);
      return pictureLink(run);
    },
  });
}

/** The sampler's path and the prompt's text slots a remove pass copies. */
export interface RemoveSource {
  readonly path: SamplingPath;
  readonly texts: readonly TemplateSlot[];
}

/**
 * The remove pass (nodes 7001–7099): an inpainting pass over the mask's blue channel on the init image, sampled by a copy of the
 * sampler that reads `prompt` from its own copy of the conditioning (which holds no picture), so the area edit keeps the template's own
 * text and the remove pass has no picture of what it takes away to draw back. The picture is not yet the output's.
 * @throws {Error} when the graph's prompt or sampler cannot be copied (as for a detail area).
 */
export function addRemove(
  run: Run,
  at: { readonly init: ResolvedImage; readonly mask: ResolvedImage; readonly prompt: string },
  source: RemoveSource,
): PassResult {
  return inpaintPass(run, {
    init: at.init,
    mask: at.mask,
    first: REMOVE_FIRST,
    channel: AREA_CHANNELS.remove,
    pass: 'remove',
    sample: (noised) =>
      cloneSampling(run, source.path, {
        first: REMOVE_FIRST + COPY_AT,
        latent: noised,
        strength: 1,
        conditioning: addAreaConditioning(run, { first: REMOVE_FIRST, prompt: at.prompt }, source),
      }),
  });
}
