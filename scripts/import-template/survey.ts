/**
 * `survey`: the run-time build's own verdict on every open image template of the templates package, over the engine's whole node
 * list — the research set's text-to-image templates first, then every edit, inpaint, outpaint and ControlNet one. One line each:
 * bound with its proposed defaults (the graph passes the node list's check too), or refused with the first reason; and a summary
 * against the research's hand-read defaults.
 */
import {
  bindGraph,
  convertWorkflow,
  graphIssues,
  isOpenImageTemplate,
  templateKindOf,
} from '../../packages/core/src/template-catalog/index.ts';
import { defaultsRowOf, RESEARCH_SET } from './research-set.ts';

import type { ObjectInfoFixture } from '../../packages/contracts/src/index.ts';
import type {
  BindRefusal,
  Proposal,
  Refusal,
  TemplateKind,
  UiWorkflow,
} from '../../packages/core/src/template-catalog/index.ts';
import type { TemplateStore } from './templates.ts';

/** One template's survey result. */
export type SurveyLine =
  | {
      readonly name: string;
      readonly kind?: TemplateKind;
      readonly bound: true;
      readonly proposal: Proposal;
      /** What the converter changed to build it (extra saved values dropped, an unlisted choice replaced). */
      readonly warnings?: readonly string[];
    }
  | {
      readonly name: string;
      readonly kind?: TemplateKind;
      readonly bound: false;
      /** The first refusal, short. */
      readonly reason: string;
      /** Every refusal in plain words, one phrase each. */
      readonly refusals: readonly string[];
    };

/** The proposed defaults differing from the research row of the template, one phrase per difference (empty = equal). */
export function defaultsDifferences(name: string, proposal: Proposal): string[] {
  const expected = defaultsRowOf(name);
  if (expected === undefined) {
    return [`no row in the research table`];
  }
  const actual = {
    steps: proposal.steps,
    cfg: proposal.cfg,
    sampler: proposal.sampler,
    scheduler: proposal.scheduler,
    width: proposal.width,
    height: proposal.height,
  };
  return (Object.keys(actual) as (keyof typeof actual)[])
    .filter((key) => actual[key] !== expected[key])
    .map((key) => `${key} ${String(actual[key])} (research: ${String(expected[key])})`);
}

/** One refusal in plain words: what is wrong and where. */
const phrase = ({
  message,
  node,
  class: cls,
}: Pick<Refusal | BindRefusal, 'message' | 'node' | 'class'>): string =>
  node === undefined ? message : `${message} (${cls ?? 'node'} ${node})`;

/** The reason a conversion was refused: the first refusal with its class and node, and how many more there are. */
function conversionReason(refusals: readonly Refusal[]): string {
  const [first] = refusals;
  const more = refusals.length - 1;
  const where = first?.node === undefined ? '' : ` ${first.class ?? ''} ${first.node}`.trimEnd();
  return `${first?.code ?? 'refused'}${where}${more > 0 ? ` (+${String(more)} more)` : ''}`;
}

/**
 * Converts and binds one template and asks the node list whether the engine runs the graph, as the run-time build does: bound with
 * its proposal, or refused with the first reason (and how many more).
 */
export function surveyTemplate(
  name: string,
  ui: UiWorkflow,
  fixture: ObjectInfoFixture,
): SurveyLine {
  const kind = templateKindOf(ui);
  const converted = convertWorkflow(ui, fixture);
  if (!converted.ok) {
    return {
      name,
      kind,
      bound: false,
      reason: conversionReason(converted.refusals),
      refusals: converted.refusals.map(phrase),
    };
  }
  const bound = bindGraph(converted.value, fixture.specs);
  if (!bound.ok) {
    const first = bound.refusals[0];
    return {
      name,
      kind,
      bound: false,
      reason: `${first?.code ?? 'refused'}: ${first?.message ?? ''}`,
      refusals: bound.refusals.map(phrase),
    };
  }
  const issues = graphIssues(bound.value.graph, bound.value.files, fixture);
  if (issues.length > 0) {
    return {
      name,
      kind,
      bound: false,
      reason: `engine refuses the graph: ${issues[0] ?? ''}${issues.length > 1 ? ` (+${String(issues.length - 1)} more)` : ''}`,
      refusals: issues,
    };
  }
  return {
    name,
    kind,
    bound: true,
    proposal: bound.value.proposal,
    warnings: (converted.value.warnings ?? []).map(phrase),
  };
}

const describe = (proposal: Proposal): string =>
  `${String(proposal.steps)} steps, cfg ${String(proposal.cfg ?? '-')}, ${proposal.sampler ?? '-'}/${proposal.scheduler ?? '-'}, ${String(proposal.width)}x${String(proposal.height)}`;

/** The kind of a line when it is not text to image, as a tag. */
const tag = (line: SurveyLine): string =>
  line.kind === undefined || line.kind === 'text-to-image' ? '' : ` [${line.kind}]`;

/** The printed lines of a survey: one per template (a bound one's warnings under it), then the summary. */
export function surveyReport(lines: readonly SurveyLine[]): string[] {
  const out = lines.flatMap((line) =>
    line.bound
      ? [
          `bound   ${line.name}${tag(line)}  ${describe(line.proposal)}`,
          ...(line.warnings ?? []).map((warning) => `        warning: ${warning}`),
        ]
      : [`refused ${line.name}${tag(line)}  ${line.reason}`],
  );
  const bound = lines.filter((line): line is Extract<SurveyLine, { bound: true }> => line.bound);
  const differing = bound
    .filter((line) => line.kind === undefined || line.kind === 'text-to-image')
    .flatMap((line) =>
      defaultsDifferences(line.name, line.proposal).map((d) => `${line.name}: ${d}`),
    );
  out.push(`survey: ${String(bound.length)} bound of ${String(lines.length)}`);
  out.push(
    differing.length === 0
      ? `defaults: every bound template equals the research's hand-read row`
      : `defaults differ from the research table:\n  ${differing.join('\n  ')}`,
  );
  return out;
}

/**
 * Runs the survey over the store's open image templates on the engine's whole node list: the research's 38 first, then every other
 * one the index holds (edit, inpaint, outpaint, ControlNet), in the index's order. A file that cannot be read is a refused line.
 */
export async function runSurvey(
  store: TemplateStore,
  fixture: ObjectInfoFixture,
): Promise<SurveyLine[]> {
  const lines: SurveyLine[] = [];
  const listed = new Set(RESEARCH_SET);
  const others = [...store.index.keys()].filter((name) => !listed.has(name));
  for (const name of [...RESEARCH_SET, ...others]) {
    try {
      const { ui } = await store.workflow(name);
      const row = store.index.get(name);
      if (listed.has(name) || (row !== undefined && isOpenImageTemplate(row, ui, fixture))) {
        lines.push(surveyTemplate(name, ui, fixture));
      }
    } catch (error) {
      if (!listed.has(name)) {
        continue; // an index row with no readable file is no template of the survey: nothing to judge
      }
      throw error;
    }
  }
  return lines;
}
