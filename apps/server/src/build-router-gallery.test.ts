import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { buildProjects } from './build-router-gallery.ts';

import type { RouterContext } from './router-context.ts';

/** A context with only what `buildProjects` reads while building; the stores are never touched by the call under test. */
const contextWith = (moving: boolean): RouterContext =>
  ({
    config: { paths: { engine: 'engine' }, dataDir: 'data' },
    layout: { engineHome: () => 'engine' },
    stores: {},
    bus: {},
    settings: { config: () => ({}) },
    warn: () => undefined,
    galleryMove: {
      guard: <T>(work: () => T): T => {
        if (moving) {
          throw new AppError('CONFLICT', 'The gallery is being moved', {
            details: { reason: 'moving' },
          });
        }
        return work();
      },
    },
  }) as unknown as RouterContext;

describe('buildProjects and the gallery move', () => {
  it('refuses projects.add while the gallery moves: a project added then would stay in the old folder', () => {
    const routes = buildProjects(contextWith(true), {} as never, {} as never);

    expect(() => routes.addProject({ name: 'late' } as never)).toThrow(
      expect.objectContaining({ code: 'CONFLICT', details: { reason: 'moving' } }),
    );
  });
});
