import { nextFreeId, SKIP_REFUSAL } from '@onart/contracts';
import { skipRefusal } from '@onart/core';
import { z } from 'zod';

import { comfyCall } from './comfy-http.ts';
import { engineUnreachable } from './comfy-errors.ts';
import { ENGINE_SECRET_HEADER, engineAuthHeaders } from './engine-secret.ts';

import type { ComfyGraph, SkipRefusalReason, SkipResult } from '@onart/contracts';

/** The class of the pack's node that lets a sampler stop at a step boundary (`onart_ops/skip.py`): MODEL in, MODEL out. */
const SKIP_NODE = 'OnartSkippable';

/** The sampler classes of a graph; a graph with more than one of them has two passes. */
const SAMPLER_CLASSES: ReadonlySet<string> = new Set([
  'KSampler',
  'KSamplerAdvanced',
  'SamplerCustom',
  'SamplerCustomAdvanced',
]);

/** The samplers that adapt their own step, so a stop at a step boundary means nothing. */
const UNCOUNTED_SAMPLERS: ReadonlySet<string> = new Set(['dpm_adaptive', 'dpm_fast']);

/** Whether an input value is a link to another node's output. */
const isLink = (value: unknown): value is readonly [string, number] =>
  Array.isArray(value) && value.length === 2 && typeof value[0] === 'string';

/**
 * The graph with {@link SKIP_NODE} spliced into the MODEL link of its one sampler pass (of the guider when the sampler is
 * `SamplerCustomAdvanced`), so the model the sampler reads carries the stop hook; `undefined` when the graph has no such single
 * pass: none or two sampler passes (a stop would hand a refiner a latent it does not expect), a sampler that cannot stop at a
 * step, or a pass that reads no MODEL link. The node changes no pixel unless the studio asks for a skip. `graph` is not changed.
 */
export const spliceSkippable = (graph: ComfyGraph): ComfyGraph | undefined => {
  const nodes = Object.values(graph);
  const passes = nodes.filter((node) => SAMPLER_CLASSES.has(node.class_type));
  const counted = !nodes.some((node) => UNCOUNTED_SAMPLERS.has(String(node.inputs.sampler_name)));
  if (passes.length !== 1 || !counted) {
    return undefined;
  }
  const spliced = structuredClone(graph);
  const pass = Object.values(spliced).find((node) => SAMPLER_CLASSES.has(node.class_type));
  const guider = pass?.inputs.guider;
  const reader = isLink(guider) ? spliced[guider[0]] : pass;
  const model = reader?.inputs.model;
  if (reader === undefined || !isLink(model)) {
    return undefined;
  }
  const id = String(nextFreeId(spliced));
  spliced[id] = { class_type: SKIP_NODE, inputs: { model } };
  reader.inputs.model = [id, 0];
  return spliced;
};

/** Whether the running engine has one node class of the pack: asked once per engine start, the answer kept for the run of that engine. */
export interface NodeProbe {
  has(port: number): Promise<boolean>;
}

/**
 * `GET /object_info/<node>`: the pack's nodes are copied into an engine only at some starts, so an older engine may not have one, and
 * a prompt naming a node an engine lacks is refused whole. A failed ask counts as no node. The answer is kept by the engine's start
 * (its port and the secret it was given, new at every start), so a restart asks again.
 */
export const makeNodeProbe = (node: string): NodeProbe => {
  let known: { readonly start: string; readonly has: boolean } | undefined;
  return {
    has: async (port) => {
      const start = `${String(port)}:${engineAuthHeaders(port)[ENGINE_SECRET_HEADER] ?? ''}`;
      if (known?.start !== start) {
        const answer = await comfyCall(port, 'GET', `/object_info/${node}`).catch(() => undefined);
        const body = answer?.status === 200 ? answer.body : undefined;
        known = { start, has: typeof body === 'object' && body !== null && node in body };
      }
      return known.has;
    },
  };
};

/** The probe of {@link SKIP_NODE}. */
export const makeSkipNodeProbe = (): NodeProbe => makeNodeProbe(SKIP_NODE);

/** What `POST /onart/skip` answers when it honours a skip. */
const HonouredSchema = z.looseObject({ steps_done: z.number(), steps_total: z.number() });

/** What it answers when it refuses (409): the engine's own reason. */
const RefusedSchema = z.looseObject({ reason: z.string() });

/** The engine's reasons (`onart_ops/skip.py`) and the studio's. */
const REASONS: Readonly<Record<string, SkipRefusalReason>> = {
  not_running: SKIP_REFUSAL.notRunning,
  not_sampling: SKIP_REFUSAL.notSampling,
  too_early: SKIP_REFUSAL.tooEarly,
  last_step: SKIP_REFUSAL.lastStep,
};

/**
 * Asks the engine to stop the sampler of a prompt at the end of the step in flight. An engine without the route (an older pack)
 * has no node to stop, so it reads as no sampler to stop.
 * @throws {AppError} `CONFLICT` with a `SKIP_REFUSAL` reason when the engine refuses; `ENGINE_UNAVAILABLE` when it does not
 * answer or answers what the pack never sends.
 */
export const skipPrompt = async (port: number, promptId: string): Promise<SkipResult> => {
  const answer = await comfyCall(port, 'POST', '/onart/skip', { prompt_id: promptId });
  if (answer.status === 200) {
    const honoured = HonouredSchema.safeParse(answer.body);
    if (honoured.success && honoured.data.steps_done > 0 && honoured.data.steps_total > 0) {
      return { stepsDone: honoured.data.steps_done, stepsTotal: honoured.data.steps_total };
    }
  }
  if (answer.status === 404) {
    throw skipRefusal(SKIP_REFUSAL.notSampling);
  }
  const refused = answer.status === 409 ? RefusedSchema.safeParse(answer.body) : undefined;
  const reason = refused?.success === true ? REASONS[refused.data.reason] : undefined;
  if (reason !== undefined) {
    throw skipRefusal(reason);
  }
  throw engineUnreachable(`POST /onart/skip answered ${String(answer.status)}`);
};
