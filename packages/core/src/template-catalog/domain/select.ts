import { OUTPUTS, SAVE_ADVANCED } from './allow.ts';
import { NOT_GENERATORS } from './generators.ts';

import type { IndexEntry } from './index-entry.ts';
import type { UiNode, UiWorkflow } from './ui.ts';
import type { ComfyGraph, ObjectInfoFixture } from '@onart/contracts';

/** Hugging Face owners whose models the studio does not list (policy). A template whose files sit under one is left out. */
export const DENIED_OWNERS: readonly string[] = ['kandinskylab'];

/** The video nodes: a template with one is a video template, whatever its thumbnail is. */
const VIDEO = ['SaveVideo', 'LoadVideo', 'CreateVideo'];

/** Every node of a workflow, subgraph inner nodes included. */
const allNodes = (ui: UiWorkflow): UiNode[] => [
  ...(ui.nodes ?? []),
  ...(ui.definitions?.subgraphs ?? []).flatMap((one) => [...(one.nodes ?? [])]),
];

/** Whether a template is an open image one: an image out, no partner API, no video. Whether it takes an image is told on its converted cone. */
export function isOpenImageTemplate(
  row: IndexEntry,
  ui: UiWorkflow,
  fixture: ObjectInfoFixture,
): boolean {
  const types = allNodes(ui).map((one) => one.type);
  const closed =
    row.name in NOT_GENERATORS ||
    row.openSource === false ||
    (row.tags ?? []).includes('API') ||
    types.some((type) => VIDEO.includes(type)) ||
    types.some((type) => fixture.apiNodes.includes(type));
  const image =
    row.mediaType === 'image' && types.some((type) => [...OUTPUTS, SAVE_ADVANCED].includes(type));
  return !closed && image;
}

/** Whether a workflow has a node that loads a picture, in the top graph or a subgraph; false for none (a template the index lacks). */
export const hasImageLoader = (ui: UiWorkflow | undefined): boolean =>
  ui !== undefined && allNodes(ui).some((node) => isImageLoader(node.type));

/** Whether a node class loads a picture the job does not make: the mark of an edit template. */
export const isImageLoader = (cls: string): boolean => cls.startsWith('LoadImage');

/** What an open image template does: draws from text, edits a picture, fills an area, extends a picture, or follows a ControlNet. */
export type TemplateKind = 'text-to-image' | 'edit' | 'inpaint' | 'outpaint' | 'controlnet';

/** The node classes that name a kind of template, the first row that matches a class of the workflow wins. */
const KIND_MARKERS: readonly (readonly [
  Exclude<TemplateKind, 'text-to-image' | 'edit'>,
  RegExp,
])[] = [
  ['outpaint', /Outpaint/],
  ['controlnet', /ControlNet|ModelPatch/],
  ['inpaint', /Inpaint|NoiseMask|Painter/],
];

/** The kind of a template, read from its node classes alone: a picture loader without a marker is an edit. */
export function templateKindOf(ui: UiWorkflow): TemplateKind {
  const types = allNodes(ui).map((one) => one.type);
  const marked = KIND_MARKERS.find(([, marker]) => types.some((type) => marker.test(type)));
  if (marked !== undefined) {
    return marked[0];
  }
  return types.some((type) => isImageLoader(type)) ? 'edit' : 'text-to-image';
}

/** Whether the converted graph (the live output's cone) takes an image in: not a text-to-image template. */
export const takesImage = (graph: ComfyGraph): boolean =>
  Object.values(graph).some((node) => isImageLoader(node.class_type));
