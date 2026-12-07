import { engineJobOf } from '@onart/contracts';

import { buildTemplateGraph, WINDOWS_SEPARATOR } from './build-job.ts';

import type { TemplateEntry } from '@onart/contracts';
import type {
  AreaPicture,
  BuildOptions,
  EngineJob,
  ModelAdapter,
  ResolvedJob,
  RunPlacement,
} from '@onart/contracts';

/**
 * The adapter of one catalog entry: its manifest and a pure `buildJob` that writes the job into the entry's
 * converted graph, with the recipes of its mode (a start image, an area edit, references) and the job's LoRAs spliced in after the
 * diffusion loader; the engine stages the pictures the job carries. A placement moves the text encoder to the processor where the
 * graph's loader has a `device`. `separator` is the engine's folder separator in its file
 * lists (a backslash on Windows, a slash elsewhere): a file in a collision folder is named with it. Asked for `pictures`, the area
 * passes of the graph also preview what they drew, and the job lists them.
 */
export function makeTemplateAdapter(
  entry: TemplateEntry,
  separator: string = WINDOWS_SEPARATOR,
): ModelAdapter {
  return {
    manifest: entry.manifest,
    buildJob(job: ResolvedJob, placement?: RunPlacement, options?: BuildOptions): EngineJob {
      const pictures: AreaPicture[] | undefined = options?.pictures === true ? [] : undefined;
      const built = engineJobOf(
        job,
        entry.manifest.engine,
        buildTemplateGraph(entry, job, separator, { placement, pictures }),
      );
      return pictures === undefined || pictures.length === 0 ? built : { ...built, pictures };
    },
  };
}
