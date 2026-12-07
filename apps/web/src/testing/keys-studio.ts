import { fakeFrame, makeFakeGallery } from './fake-gallery.ts';
import { fakeParamsStudio } from './params-studio.ts';

import type { StudioClient } from '../shared/api/index.ts';
import type { FakeGallery } from './fake-gallery.ts';
import type { ParamsStudio } from './params-studio.ts';

/** A studio that answers both the gallery and the parameters panel, for tests that press keys across the page. */
export interface KeysStudio {
  /** The gallery fake: its `studio` carries the client and the event stream, `frames` the frames (newest first). */
  gallery: FakeGallery;
  /** The panel fake: `presets` is where a saved prompt lands. */
  params: ParamsStudio;
  /** The open project's id. */
  project: string;
}

/**
 * Builds a studio with `frames` frames in the first project (the gallery fake) and the panel's procedures
 * (`profiles`, `presets`, `loras`, `prompt` of the params fake) grafted onto the same client.
 */
export function fakeKeysStudio(frames = 3): KeysStudio {
  const gallery = makeFakeGallery();
  const params = fakeParamsStudio();
  const project = gallery.studio.projects[0]?.id ?? '';
  gallery.frames = Array.from({ length: frames }, () => fakeFrame({ projectId: project }));
  const base = gallery.studio.client as unknown as Record<string, unknown>;
  const panel = params.client as unknown as Record<string, unknown>;
  gallery.studio.client = {
    ...base,
    profiles: panel.profiles,
    presets: panel.presets,
    loras: panel.loras,
    prompt: panel.prompt,
  } as unknown as StudioClient;
  return { gallery, params, project };
}
