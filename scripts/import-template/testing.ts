/**
 * Test support of the importer: the committed `/object_info` fixture and small hand-made UI workflows (the shape of ComfyUI's
 * templates, a few nodes each), so the converter and the binder are tested without the template wheels or a network.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ENTRY_FILES } from '../../adapters/comfy-template/src/entries.ts';
import { bindGraph, convertWorkflow } from '../../packages/core/src/template-catalog/index.ts';

import type { ObjectInfoFixture, TemplateEntry } from '../../packages/contracts/src/index.ts';
import type {
  ModelRef,
  RepoLookup,
  RepoView,
  UiInput,
  UiNode,
  UiSubgraph,
  UiWorkflow,
} from '../../packages/core/src/template-catalog/index.ts';

type RepoFile = RepoView['files'][number];

const REPO = join(import.meta.dirname, '..', '..');

/** The committed fixture, as the importer reads it. */
export const loadFixture = (): ObjectInfoFixture =>
  JSON.parse(
    readFileSync(
      join(REPO, 'adapters', 'comfy-template', 'src', 'fixtures', 'object-info.json'),
      'utf8',
    ),
  ) as ObjectInfoFixture;

/** The committed entries as the seed file holds them (raw JSON, not parsed), in id order. */
export const seededEntries = (): readonly TemplateEntry[] =>
  ENTRY_FILES.map((file) => file.entry as TemplateEntry);

/** The committed entry of an id. @throws when the seed holds none */
export const seededEntry = (id: string): TemplateEntry => {
  const found = seededEntries().find((entry) => entry.manifest.id === id);
  if (found === undefined) {
    throw new Error(`the seed holds no entry ${id}`);
  }
  return found;
};

/**
 * A Hugging Face lookup over the repos the workflows' model files name, each file answered from its name alone (1 MB, a sha256 made of
 * its path), so the planning of roles runs with no network.
 */
export function repoLookupOf(
  workflows: readonly UiWorkflow[],
  nodeList: ObjectInfoFixture,
): RepoLookup {
  const repos = new Map<string, Map<string, RepoFile>>();
  for (const workflow of workflows) {
    const converted = convertWorkflow(workflow, nodeList);
    const bound = converted.ok ? bindGraph(converted.value, nodeList.specs) : undefined;
    for (const file of bound?.ok === true ? bound.value.files : []) {
      const found = /^https:\/\/huggingface\.co\/([\w.-]+\/[\w.-]+)\/resolve\/[^/]+\/([^?#]+)/.exec(
        file.url,
      );
      if (found?.[1] !== undefined && found[2] !== undefined) {
        const files = repos.get(found[1]) ?? new Map<string, RepoFile>();
        repos.set(found[1], files);
        files.set(found[2], {
          path: found[2],
          bytes: 1_000_000,
          sha256: createHash('sha256').update(`${found[1]}/${found[2]}`).digest('hex'),
        });
      }
    }
  }
  return (id) =>
    Promise.resolve({
      id,
      sha: 'c'.repeat(40),
      gated: false,
      files: [...(repos.get(id)?.values() ?? [])],
    });
}

/** A UI node. */
export const node = (
  id: number,
  type: string,
  widgets?: unknown,
  extra: {
    inputs?: readonly UiInput[];
    mode?: number;
    models?: readonly ModelRef[];
    wide?: boolean;
  } = {},
): UiNode => ({
  id,
  type,
  mode: extra.mode ?? 0,
  widgets_values: widgets,
  inputs: extra.inputs ?? [],
  properties: extra.models === undefined ? {} : { models: extra.models },
});

/** An input of a UI node: a socket (`link` set) or a widget (`widget` set, `link` null or set). */
export const input = (name: string, link: number | null, widget = false): UiInput => ({
  name,
  link,
  ...(widget ? { widget: { name } } : {}),
});

/** A top-level link `[id, origin, originSlot, target, targetSlot, type]`. */
export const link = (
  id: number,
  [origin, originSlot]: readonly [number, number],
  [target, targetSlot]: readonly [number, number],
) => [id, origin, originSlot, target, targetSlot, 'X'] as const;

/** A subgraph-level link (object form). */
export const sublink = (
  id: number,
  [origin, originSlot]: readonly [number, number],
  [target, targetSlot]: readonly [number, number],
) => ({
  id,
  origin_id: origin,
  origin_slot: originSlot,
  target_id: target,
  target_slot: targetSlot,
});

/** A model reference as `properties.models` holds it. */
export const model = (
  name: string,
  directory: string,
  repo = 'Comfy-Org/test',
  path = '',
): ModelRef => ({
  name,
  directory,
  url: `https://huggingface.co/${repo}/resolve/main/${path}${name}?download=true`,
});

/** A workflow of the given nodes and links. */
export const workflow = (
  nodes: readonly UiNode[],
  links: readonly (readonly unknown[])[],
  more: Omit<UiWorkflow, 'nodes' | 'links'> = {},
): UiWorkflow => ({ nodes, links: links as NonNullable<UiWorkflow['links']>, ...more });

/**
 * The smallest text-to-image workflow the binder takes (the shape of SDXL's template): a checkpoint, two prompts, a `KSampler`
 * with a seed control slot, an `EmptyLatentImage`, a decode and a `SaveImage`. Ids: 1 checkpoint, 2 positive, 3 negative,
 * 4 `KSampler`, 5 latent, 6 decode, 7 save.
 */
export function simpleT2i(
  options: { sampler?: unknown[]; latent?: unknown[]; negativeLink?: number } = {},
): UiWorkflow {
  return workflow(
    [
      node(7, 'SaveImage', ['out'], { inputs: [input('images', 37)] }),
      node(2, 'CLIPTextEncode', ['a positive prompt'], { inputs: [input('clip', 39)] }),
      node(3, 'CLIPTextEncode', ['a negative prompt'], { inputs: [input('clip', 40)] }),
      node(4, 'KSampler', options.sampler ?? [123, 'randomize', 25, 7, 'dpmpp_2m', 'karras', 1], {
        inputs: [
          input('model', 38),
          input('positive', 33),
          input('negative', options.negativeLink ?? 34),
          input('latent_image', 35),
        ],
      }),
      node(5, 'EmptyLatentImage', options.latent ?? [1024, 1024, 1]),
      node(6, 'VAEDecode', undefined, { inputs: [input('samples', 36), input('vae', 41)] }),
      node(1, 'CheckpointLoaderSimple', ['base.safetensors'], {
        models: [model('base.safetensors', 'checkpoints', 'owner/base')],
      }),
      node(8, 'MarkdownNote', ['notes']),
    ],
    [
      link(33, [2, 0], [4, 1]),
      link(34, [3, 0], [4, 2]),
      link(35, [5, 0], [4, 3]),
      link(36, [4, 0], [6, 0]),
      link(37, [6, 0], [7, 0]),
      link(38, [1, 0], [4, 0]),
      link(39, [1, 1], [2, 0]),
      link(40, [1, 1], [3, 0]),
      link(41, [1, 2], [6, 1]),
    ],
  );
}

/** A subgraph definition. */
export const subgraph = (
  id: string,
  { inputs, outputs }: { inputs: readonly string[]; outputs: readonly string[] },
  nodes: readonly UiNode[],
  links: NonNullable<UiSubgraph['links']>,
): UiSubgraph => ({
  id,
  name: id,
  inputs: inputs.map((name) => ({ name })),
  outputs: outputs.map((name) => ({ name })),
  nodes,
  links,
});
