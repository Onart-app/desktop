import { preflightProblemsOf, preflightWayOf, PRODUCT_NAME } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import { errorCode, formatWholeGb, pathReasonLine, refusalData } from '../../shared/lib/index.ts';

import type { InstallWay, PreflightProblem } from '@onart/contracts';

/** Why an install or sync did not start, read from the failed call. */
export type StartFailure =
  /** `CONFLICT`: the state changed under the user (a second tab, a job came in); refetch, show no text. */
  | { kind: 'conflict' }
  /** The installer's checks refused: one short Ukrainian line each, under the button, and the way out of the first problem. */
  | { kind: 'refused'; lines: string[]; way: InstallWay }
  /** Anything else: «Бекенд не відповідає» when no answer came (a network failure), «Не вдалося» when the studio did answer. */
  | { kind: 'unreachable'; text: string };

const words = () => w().web.entities.environment.problems;

/** The shown form of a version minimum: `0.11.0` is «0.11», `2.30.0` is «2.30». */
const shortVersion = (version: string): string => version.split('.').slice(0, 2).join('.');

/** One refusal as a short Ukrainian fact. */
function problemLine(problem: PreflightProblem): string {
  switch (problem.kind) {
    case 'tool-missing':
      return words().toolMissing(problem.tool);
    case 'tool-old':
      return words().toolOld(problem.tool, shortVersion(problem.minimum));
    case 'space':
      return words().space(problem.drive, formatWholeGb(problem.needGb));
    case 'place':
      return words().place;
    case 'resources':
      return words().resources(PRODUCT_NAME);
    case 'long':
      return words().long(problem.path, problem.max);
    case 'folder':
      return folderLine(problem);
  }
}

/** A refused engine folder: the folder, why in the folder rows' own words, and the folder it lies in or holds when one is named. */
function folderLine(problem: Extract<PreflightProblem, { kind: 'folder' }>): string {
  const why = pathReasonLine(problem.reason, problem.what, problem.path);
  if (why === undefined) {
    return words().place;
  }
  return problem.at === undefined
    ? words().folder(problem.path, why)
    : words().folderAt(problem.path, why, problem.at);
}

/**
 * Reads a failed `environment.install | sync` as a kind, never as the studio's English text: `CONFLICT`
 * refetches, `INVALID_INPUT` with typed `details.problems` (the oRPC error's `data`) becomes one line per
 * problem, anything else is «Бекенд не відповідає» (no answer) or «Не вдалося» (the studio answered with another error).
 */
export function startFailureOf(error: unknown): StartFailure {
  const code = errorCode(error);
  if (code === 'CONFLICT') {
    return { kind: 'conflict' };
  }
  if (code === 'INVALID_INPUT') {
    const data = refusalData(error);
    const problems = preflightProblemsOf(data);
    const [first] = problems;
    if (first !== undefined) {
      return { kind: 'refused', lines: problems.map(problemLine), way: preflightWayOf(first) };
    }
  }
  return { kind: 'unreachable', text: code === null ? w().common.backendSilent : words().failed };
}
