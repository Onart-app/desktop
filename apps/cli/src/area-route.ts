import {
  areaRouteOf,
  AssetIdSchema,
  ERROR_CODES,
  ProjectSchema,
  PromptCorrectionSchema,
  PromptTextsSchema,
} from '@onart/contracts';

import { CliAbort } from './failure.ts';
import { ask, askHelper } from './studio-call.ts';

import type { GenerationRequest, ProjectId, PromptAreaKind } from '@onart/contracts';
import type { HelperBound, StudioContext } from './studio-call.ts';

/** The answers of the assistant that mean it cannot write now: the run then goes with the ready texts. */
export const ASSISTANT_GAPS: ReadonlySet<string> = new Set([
  ERROR_CODES.LLM_UNAVAILABLE,
  ERROR_CODES.LLM_NO_VISION,
]);

/** Which area kinds the assistant writes the prompt of when the area has no text and no brief: the switches of a project's profile. */
export type AreaRoutes = Readonly<Partial<Record<'remove' | 'edit' | 'detail', boolean>>>;

/**
 * The switches of the profile the workspace of `projectId` uses (`settings.prompts`, defaults filled in), the one rule every door follows.
 * @throws {CliAbort} with the studio's failure when it cannot be read.
 */
export async function routesOfProject(
  ctx: StudioContext,
  projectId: ProjectId,
): Promise<AreaRoutes> {
  const projects = await ask(ctx, 'projects.list', ProjectSchema.array(), (client, options) =>
    client.projects.list(undefined, options),
  );
  const workspace = projects.find((one) => one.id === projectId)?.workspaceId;
  const texts = await ask(ctx, 'settings.prompts', PromptTextsSchema, (client, options) =>
    client.settings.prompts(workspace === undefined ? undefined : { workspace }, options),
  );
  return texts.routes;
}

/** The kinds of a request's areas whose prompt is still unwritten: the area edit (an image with a mask and no prompt) and the remove areas with no text. */
function unwrittenKinds(request: GenerationRequest): PromptAreaKind[] {
  const areaEdit = request.init !== undefined && request.mask !== undefined;
  return [
    ...(areaEdit && request.remove?.prompt === undefined && request.remove !== undefined
      ? (['remove'] as const)
      : []),
    ...(areaEdit && request.prompt.trim() === '' ? (['edit'] as const) : []),
  ];
}

/** What routing a request's areas came to: the request, and why the assistant did not write where it was asked to. */
export interface Routed {
  readonly request: GenerationRequest;
  readonly warnings: string[];
}

/**
 * `request` with the area prompts its project's routes ask the assistant for: an area edit with no prompt, and remove areas with no
 * text, each by `areaRouteOf` (a text that was given goes as it is). The assistant writes from the base picture and its painted area
 * (`prompt.correct` with `areaKind`); with none that answers or sees, or one that cannot see, the request goes as it is, with the kind's
 * ready text, and `warnings` says why. The call is bounded by `bound`, the run's own wait. A request with no area to write for makes no call.
 * @throws {CliAbort} for any other failure of the assistant's call.
 */
export async function withAreaRoutes(
  ctx: StudioContext,
  request: GenerationRequest,
  at: { projectId: ProjectId; bound: HelperBound },
): Promise<Routed> {
  const kinds = unwrittenKinds(request);
  const { init } = request;
  if (kinds.length === 0 || init === undefined) {
    return { request, warnings: [] };
  }
  const routes = await routesOfProject(ctx, at.projectId);
  const mask = AssetIdSchema.safeParse(request.mask);
  let current = request;
  const warnings: string[] = [];
  for (const kind of kinds) {
    if (areaRouteOf(routes, kind, { prompt: '', idea: '' }) !== 'assistant') {
      continue;
    }
    try {
      const answer = await askHelper(ctx, {
        procedure: 'prompt.correct',
        schema: PromptCorrectionSchema,
        call: (client, options) =>
          client.prompt.correct(
            {
              positive: '',
              areaKind: kind,
              projectId: at.projectId,
              model: request.model,
              pictures: [
                {
                  role: 'base',
                  image: init,
                  ...(mask.success ? { area: mask.data } : {}),
                },
              ],
            },
            options,
          ),
        bound: at.bound,
      });
      const positive = answer.positive.trim();
      if (answer.blind === true || positive === '') {
        warnings.push(
          `the ${kind} areas were not given a prompt of their own: the assistant cannot see; the kind's ready text goes`,
        );
      } else {
        current =
          kind === 'edit'
            ? { ...current, prompt: positive }
            : { ...current, remove: { prompt: positive } };
      }
    } catch (error) {
      if (!(error instanceof CliAbort) || !ASSISTANT_GAPS.has(error.failure.error.code)) {
        throw error;
      }
      warnings.push(
        `the ${kind} areas were not given a prompt of their own (${error.failure.error.code}: ${error.failure.error.message}); the kind's ready text goes`,
      );
    }
  }
  return { request: current, warnings };
}
