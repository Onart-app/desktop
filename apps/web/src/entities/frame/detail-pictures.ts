import { FrameIdSchema, framePictures, leaveGone, NO_PICTURES } from '@onart/contracts';

import { isNotFound } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { hasParams } from './params.ts';
import { requestSourceOf } from './request-source.ts';

import type { Carried, Frame, FramePictures } from '@onart/contracts';
import type { StudioClient } from '../../shared/api/index.ts';

/** Whether a frame of the gallery is out of reach as a reference: its record is gone, or it lies in the trash or was purged. */
async function frameGone(client: StudioClient, id: string): Promise<boolean> {
  const found = FrameIdSchema.safeParse(id);
  if (!found.success) {
    return false;
  }
  try {
    return (await client.frames.get({ id: found.data })).status !== 'active';
  } catch (error) {
    if (isNotFound(error)) {
      return true;
    }
    throw error;
  }
}

/**
 * The pictures a detail pass of `frame` carries: the references and named pictures its own generation drew with (the request its
 * turn stored, `requestSourceOf`, cut to the count the frame used), less the ones that are gone (in the trash, purged: `gone` counts
 * them). A frame made without any asks nothing of its thread. An imported picture, or a frame whose request is gone, has none.
 */
export async function detailPicturesOf(
  client: StudioClient,
  frame: Frame,
): Promise<{ pictures: FramePictures; gone: number }> {
  if (!hasParams(frame) || (frame.refs.length === 0 && frame.images === undefined)) {
    return { pictures: NO_PICTURES, gone: 0 };
  }
  const source = await requestSourceOf(client, frame);
  if (source === undefined || source.own) {
    return { pictures: NO_PICTURES, gone: 0 };
  }
  const pictures = framePictures(source.frame, source.request);
  const ids = [...pictures.refs, ...Object.values(pictures.images).flat()];
  const checked = await Promise.all(
    ids.map(async (id) => ((await frameGone(client, id)) ? [id] : [])),
  );
  return leaveGone(pictures, new Set(checked.flat()));
}

/**
 * The one line that tells what a detail pass left out of the frame's references (the mode takes none or fewer, or some are gone);
 * undefined when it left nothing out.
 */
export function leftOutNote(carried: Carried, gone: number): string | undefined {
  const words = w().common;
  const lines = [
    ...(carried.left === 0
      ? []
      : [
          carried.refs === undefined && carried.images === undefined
            ? words.refsNotTaken
            : words.refsFewer,
        ]),
    ...(gone === 0 ? [] : [words.refsGone(gone)]),
  ];
  return lines.length === 0 ? undefined : lines.join('. ');
}
