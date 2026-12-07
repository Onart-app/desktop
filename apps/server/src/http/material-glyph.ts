import { AppError, MaterialIconNameSchema } from '@onart/contracts';

import { errorResponse } from './errors.ts';

import type { MaterialIcons } from '@onart/core';
import type { Context } from 'hono';
import type { Logger } from 'pino';

/** A glyph's drawing is fixed for the name, so a browser keeps it a week and asks again after. */
const WEEK = 'public, max-age=604800';

/**
 * `GET /looks/material/<name>.svg`: the Rounded, weight 500 drawing of a Material Symbols icon (outline and filled form on
 * the studio's 20-unit grid, `materialGlyphSvg`). It is not a proxy: the name is the only input, it must be a Material name
 * (`INVALID_INPUT` otherwise), and the studio fetches only from Google's fixed hosts a name its own list holds (a kept drawing is served
 * as it is); any other name is 404 and nothing is fetched. A glyph neither kept nor fetchable while Google cannot be reached is 503 (a
 * `warn` in the log); the SPA draws the default icon's square meanwhile and may ask again. Behind the Host guard like every route, no
 * client header needed (an `<img>` has none), open to the phone.
 */
export const materialGlyphHandler =
  (icons: Pick<MaterialIcons, 'glyph'>, log: Logger) =>
  async (c: Context): Promise<Response> => {
    const file = c.req.param('file') ?? '';
    const name = file.endsWith('.svg') ? file.slice(0, -'.svg'.length) : '';
    if (!MaterialIconNameSchema.safeParse(name).success) {
      return errorResponse(new AppError('INVALID_INPUT', 'Not the name of a Material icon'));
    }
    try {
      const svg = await icons.glyph(name);
      if (svg === null) {
        return errorResponse(new AppError('NOT_FOUND', 'No such Material icon'));
      }
      return new Response(svg, {
        headers: {
          'Content-Type': 'image/svg+xml',
          'Cache-Control': WEEK,
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; style-src 'none'",
          'Cross-Origin-Resource-Policy': 'same-origin',
        },
      });
    } catch (error) {
      if (error instanceof AppError && error.code === 'CONFLICT') {
        log.warn({ code: error.code, name }, error.message);
        return Response.json(error.toPayload(), { status: 503 });
      }
      throw error;
    }
  };
