import { checkGraph } from '@onart/contracts';

import { bindGraph } from '../domain/bind.ts';
import { convertWorkflow } from '../domain/convert.ts';
import { isImageLoader } from '../domain/select.ts';
import { bindingReason, conversionReason, graphReason, shapeReason } from '../domain/unbuilt.ts';

import type { Bound } from '../domain/bind.ts';
import type { Reason } from '../domain/cause.ts';
import type { Warning } from '../domain/convert-context.ts';
import type { TemplateIndex } from './ports.ts';
import type { ComfyGraph, ObjectInfoFixture } from '@onart/contracts';

/** Why a template is not a model: in plain words, and whether the engine is what cannot run it (a class it lacks, a graph it refuses). */
export interface TemplateRefusal {
  readonly reason: Reason;
  readonly engine?: true;
}

/** A template bound with the converter's warnings, or the reason it is not. */
export type Bind =
  | { ok: true; bound: Bound; sha256: string; warnings: readonly Warning[] }
  | ({ ok: false } & TemplateRefusal);

/** What the node list refuses in a graph, one line each; the inputs that name a file (`files`) are not its to check. */
export function graphIssues(
  graph: ComfyGraph,
  files: readonly { readonly node: string; readonly input: string }[],
  fixture: ObjectInfoFixture,
): string[] {
  const runtimeChoices = new Set([
    ...files.map((f) => `${graph[f.node]?.class_type ?? ''}.${f.input}`),
    // a picture the job names: the node list holds none of the studio's files
    ...Object.values(graph)
      .filter((node) => isImageLoader(node.class_type))
      .map((node) => `${node.class_type}.image`),
  ]);
  return checkGraph(graph, fixture.specs, { runtimeChoices });
}

/**
 * Converts and binds one template of the index, or says why it does not: the engine must be able to run it (no loader the studio does
 * not hold, every input within what the node list allows; the files are bound, so their names are the plan's to check).
 */
export function bindTemplate(index: TemplateIndex, fixture: ObjectInfoFixture, name: string): Bind {
  const workflow = index.workflow(name);
  if (workflow === undefined) {
    return { ok: false, reason: shapeReason() };
  }
  const converted = convertWorkflow(workflow.ui, fixture);
  if (!converted.ok) {
    const engine = converted.refusals.some((one) => one.code === 'unknown-class');
    return {
      ok: false,
      reason: conversionReason(converted.refusals),
      ...(engine ? { engine } : {}),
    };
  }
  const bound = bindGraph(converted.value, fixture.specs);
  if (!bound.ok) {
    return { ok: false, reason: bindingReason(bound.refusals) };
  }
  return graphIssues(bound.value.graph, bound.value.files, fixture).length === 0
    ? {
        ok: true,
        bound: bound.value,
        sha256: workflow.sha256,
        warnings: converted.value.warnings ?? [],
      }
    : { ok: false, reason: graphReason(bound.value.graph), engine: true };
}
