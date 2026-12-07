import { AppError } from './app-error.ts';

import type { ComfyGraph } from './adapter-object-info.ts';

// The session variant of a job's graph. The anonymous session's
// pictures and inputs never touch the engine's disk: `SaveImage` (a PNG in `output\` carrying the whole prompt graph) becomes
// our `OnartSaveMemory`, and `LoadImage` (a file in `input\`) our `OnartLoadMemory`, whose `image` is the key the studio
// stashed the bytes under (the same content name `stageInputs` would have used). Shared by the adapters' tests (their golden
// session graphs) and infra (the post-process graphs, the engine); one copy of the rewrite.

/** The class each file-bound node becomes in a session's graph. */
const SESSION_CLASS: Readonly<Record<string, string>> = {
  SaveImage: 'OnartSaveMemory',
  // a template's output may be a `PreviewImage` (`comfy-template` `OUTPUT_CLASSES`): a PNG with the graph in `temp\`
  PreviewImage: 'OnartSaveMemory',
  LoadImage: 'OnartLoadMemory',
};

/** The one input each session node keeps: everything else (`filename_prefix`, the upload widget) is file business. */
const KEPT_INPUT: Readonly<Record<string, string>> = {
  OnartSaveMemory: 'images',
  OnartLoadMemory: 'image',
};

/**
 * A class that saves or previews a result in a file of the engine (`SaveAnimatedWEBP`, `SaveVideo`, `PreviewAudio`…), or reads
 * a file from its `input\` (`LoadImageMask`, `LoadVideo`, `LoadAudio`…): in a session nothing is staged there.
 */
const FILE_CLASS = /^(?:Save|Preview|Load(?:Image|Video|Audio))/u;

/**
 * Refuses a graph whose outputs the picture's take cannot tell apart or that would touch a file: a saving, previewing or
 * file-reading node `SESSION_CLASS` does not know (it writes to `output\` or `temp\`, or reads a name nothing staged), and more
 * than one output node (the take pops the oldest picture, so a `PreviewImage` beside a `SaveImage` could file the wrong one).
 * @throws {AppError} `INVALID_INPUT` with `details.classes`.
 */
const requireKnownOutputs = (graph: ComfyGraph): void => {
  const classes = Object.values(graph).map((node) => node.class_type);
  const unknown = classes.filter(
    (name) => FILE_CLASS.test(name) && !Object.hasOwn(SESSION_CLASS, name),
  );
  const outputs = classes.filter(
    (name) =>
      name === 'OnartSaveMemory' ||
      (Object.hasOwn(SESSION_CLASS, name) && SESSION_CLASS[name] === 'OnartSaveMemory'),
  );
  if (unknown.length > 0 || outputs.length > 1) {
    throw new AppError(
      'INVALID_INPUT',
      'A graph of the anonymous session must end in one SaveImage or PreviewImage and read only through LoadImage: another output node writes a file, several leave the picture to take unclear, and another loading node finds no file',
      { details: { classes: [...unknown, ...(outputs.length > 1 ? outputs : [])] } },
    );
  }
};

/**
 * A graph's session variant: every `SaveImage` and `PreviewImage` is an `OnartSaveMemory` and every `LoadImage` an
 * `OnartLoadMemory`,
 * keeping the node id, its `images` / `image` input (a link or the key) and nothing else, so the links around it hold.
 * Returns a new graph; the argument is left as it is. A graph with neither node comes back equal.
 * @throws {AppError} `INVALID_INPUT` for a graph with an output or file-reading node this does not know, or with more than one output.
 */
export const sessionGraph = (graph: ComfyGraph): ComfyGraph => {
  requireKnownOutputs(graph);
  return Object.fromEntries(
    Object.entries(graph).map(([id, node]) => {
      const becomes = Object.hasOwn(SESSION_CLASS, node.class_type)
        ? SESSION_CLASS[node.class_type]
        : undefined;
      const kept = becomes === undefined ? undefined : KEPT_INPUT[becomes];
      if (becomes === undefined || kept === undefined) {
        return [id, node];
      }
      const value = node.inputs[kept];
      return [id, { class_type: becomes, inputs: value === undefined ? {} : { [kept]: value } }];
    }),
  );
};
