/**
 * The preset of an inpaint: a base frame and the stub's `patch` mode, so a live check or a screenshot can walk «Правити
 * ділянку» with no GPU. The stub reads no pixels, but the mask is a real one of the base's size (core checks the size against the
 * base's), so the viewer and the panel draw a painted area over the base.
 */
import { encodePng } from '@onart/infra/testing';

import { sandboxOf, STUB, submitTurn } from './scene-kit.ts';

import type { Preset } from './presets.ts';
import type { World } from './world.ts';

/** The base's size: on the stub's 8 px grid and not square, so a swapped or scaled mask shows. */
const BASE = { width: 512, height: 384 } as const;

/**
 * A mask as the studio stores one: opaque black (keep) with a white disc (repaint) left of the middle, a quarter of the short
 * side across in radius, so the painted area is plain to see and leaves the base's edges alone.
 */
const paintedMask = (width: number, height: number): Uint8Array => {
  const rgba = new Uint8Array(width * height * 4);
  const radius = Math.min(width, height) / 4;
  const [cx, cy] = [width * 0.4, height * 0.45];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const level = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= radius ? 255 : 0;
      rgba.set([level, level, level, 255], (y * width + x) * 4);
    }
  }
  return encodePng(width, height, rgba);
};

/**
 * Makes a base frame (stub `pattern`, 512×384) in the sandbox project, uploads a mask asset of its size and runs the stub's `patch`
 * mode over them as a version of the base's card. Answers `{ project, base, mask, patched }`: the base frame, the mask asset and the
 * patched frame, a second version of the base's card.
 */
const makeInpaint = async (world: World) => {
  const { client } = world;
  const project = await sandboxOf(client);
  const thread = await client.threads.ensure({ projectId: project.id, slug: 'inpaint' });
  const common = { projectId: project.id, threadId: thread.id, model: STUB, profile: 'sketch' };
  const [base] = await submitTurn(world, {
    ...common,
    mode: 'pattern',
    aspect: { ...BASE },
    prompt: 'a base picture to repaint a part of',
    seeds: [11],
    author: 'user', // the world's client is an agent; the user's own picture
  });
  if (base === undefined) {
    throw new Error('the base frame was not made');
  }
  const mask = await client.assets.upload({
    projectId: project.id,
    file: new File([new Uint8Array(paintedMask(BASE.width, BASE.height))], 'mask.png', {
      type: 'image/png',
    }),
  });
  const [patched] = await submitTurn(world, {
    ...common,
    mode: 'patch',
    prompt: 'repaint the middle',
    init: base,
    mask: mask.id,
    seeds: [12],
    asVersion: true,
  });
  return {
    project: { id: project.id, slug: project.slug },
    base,
    mask: mask.id,
    patched: patched ?? null,
  };
};

/** The inpaint preset (spread into `PRESETS`). */
export const INPAINT_PRESETS: Readonly<Record<string, Preset>> = {
  inpaint: {
    about:
      'a base frame (stub, 512×384) in the sandbox project (thread `inpaint`), a mask asset of its size, and the stub’s `patch` mode run over them as a second version of the base’s card; answers `{ project, base, mask, patched }`',
    run: makeInpaint,
  },
};
