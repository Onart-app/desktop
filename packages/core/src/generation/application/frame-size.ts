import { AppError, modeInputs } from '@onart/contracts';

import { resolveRequestSize } from '../domain/resolve-request.ts';

import type { ResolveImages } from '../../frames/index.ts';
import type { AdapterRegistry } from './ports.ts';
import type { FrameSize, FrameSizeInput, ResolvedImage } from '@onart/contracts';

/** What `makeFrameSize` needs. */
export interface FrameSizeDeps {
  adapters: AdapterRegistry;
  resolveImages: ResolveImages;
}

/** `generate.size`: the size a request would be generated at. */
export type ResolveFrameSize = (input: FrameSizeInput) => FrameSize;

/** The refs and the init of the input as resolved images, in the order given. */
const imagesOf = (
  deps: FrameSizeDeps,
  input: FrameSizeInput,
): { refs: ResolvedImage[]; init: ResolvedImage | undefined } => {
  const refIds = input.refs ?? [];
  if (input.projectId === undefined) {
    return { refs: [], init: undefined };
  }
  const images = deps.resolveImages(input.projectId, [
    ...refIds,
    ...(input.init === undefined ? [] : [input.init]),
  ]);
  return { refs: images.slice(0, refIds.length), init: images[refIds.length] };
};

/**
 * Builds `generate.size`: the output size of a request that is not submitted, by the very function a submit calls
 * (`resolveRequestSize`) — the panel's «Розмір» preview and `onart size` cannot differ from the job. Reads nothing but the
 * manifest and the dimensions of the images named.
 * @throws {AppError} `NOT_FOUND` for an unknown model or image; `INVALID_INPUT` for an unknown mode or profile, a
 * `firstRef` mode without a ref or an `init` mode without an init image.
 */
export const makeFrameSize =
  (deps: FrameSizeDeps): ResolveFrameSize =>
  (input) => {
    const adapter = deps.adapters.get(input.model);
    if (adapter === undefined) {
      throw new AppError('NOT_FOUND', `No model ${input.model}`, {
        details: { model: input.model },
      });
    }
    const { manifest } = adapter;
    const images = imagesOf(deps, input);
    const { mode } = input;
    const rule = modeInputs(manifest.modes[mode] ?? {}).size;
    if (rule === 'firstRef' && images.refs.length === 0) {
      throw new AppError(
        'INVALID_INPUT',
        `The mode ${mode} takes its size from a reference: pass one`,
        { details: { model: input.model, mode } },
      );
    }
    if (rule === 'init' && images.init === undefined) {
      throw new AppError(
        'INVALID_INPUT',
        `The mode ${mode} takes its size from the base image: pass it as init`,
        { details: { model: input.model, mode } },
      );
    }
    const size = resolveRequestSize(manifest, input, images);
    return { mode, width: size.width, height: size.height, warnings: size.warnings };
  };
