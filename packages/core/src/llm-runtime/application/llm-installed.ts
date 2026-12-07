import { fitTier } from '@onart/contracts';

import { notAssistantOf } from '../domain/engine-archs.ts';
import { estimateNeedMb, offeredContexts } from '../domain/estimate.ts';
import { baseName, quantOf, repoModelName, stemOf } from '../domain/files.ts';
import { effectiveParams, profileOf, recommendedParams } from '../domain/profiles.ts';

import type { LlmFileEntry, LlmOrigin } from './ports.ts';
import type { GgufFacts, GgufHeader, LlmInstalled, LlmModelOverrides } from '@onart/contracts';

/** A model file or a projector with what the scan learnt of it. */
export interface ScannedFile {
  readonly file: LlmFileEntry;
  readonly header: GgufHeader;
  readonly sha256: string | undefined;
}

/** What judges a model: the user's overrides, the GPU's memory and the PC's RAM. */
export interface InstalledContext {
  readonly overrides: Readonly<Record<string, LlmModelOverrides>>;
  readonly gpuTotalMb: number | null;
  readonly ramTotalMb: number | null;
}

/** The header's facts, when it was read whole. */
export const factsOf = (header: GgufHeader): GgufFacts | undefined =>
  'complete' in header && header.complete ? header.facts : undefined;

const huggingFaceUrl = (origin: LlmOrigin): string =>
  `https://huggingface.co/${origin.repo}/tree/${origin.revision}`;

/** The row's name: the repo's model name, else the file's own `general.name`, else its stem. */
const nameOf = (id: string, facts: GgufFacts | undefined, origin: LlmOrigin | undefined): string =>
  origin === undefined ? (facts?.name ?? stemOf(id)) : repoModelName(origin.repo);

/**
 * The layers «Частково» puts on the card: the stored number kept inside the model's layer count (a stored value can never name
 * more layers than the model has) and as it is when the header gives no count; none when nothing is stored.
 */
export const gpuLayersOf = (
  stored: number | undefined,
  count: number | undefined,
): number | undefined => (stored === undefined ? undefined : Math.min(stored, count ?? stored));

/** The fields that exist only when the model has a projector, a readable header or an origin. */
const optionalParts = (
  model: ScannedFile,
  projector: ScannedFile | undefined,
  origin: LlmOrigin | undefined,
): Partial<LlmInstalled> => {
  const facts = factsOf(model.header);
  const notAssistant = notAssistantOf(facts);
  return {
    ...(projector === undefined
      ? {}
      : { projector: { name: baseName(projector.file.id), bytes: projector.file.bytes } }),
    ...('broken' in model.header ? { broken: true as const } : {}),
    ...('newerVersion' in model.header ? { needsNewerEngine: true as const } : {}),
    ...(notAssistant === undefined ? {} : { notAssistant }),
    ...(facts?.architecture === undefined ? {} : { architecture: facts.architecture }),
    ...(facts?.contextLength === undefined ? {} : { contextMax: facts.contextLength }),
    ...(facts?.blockCount === undefined ? {} : { layers: facts.blockCount }),
    ...(origin === undefined
      ? {}
      : { origin: { repo: origin.repo, revision: origin.revision, url: huggingFaceUrl(origin) } }),
  };
};

/**
 * One installed model as the pick list and the card show it: the header's facts, its family
 * profile (level 1), the user's overrides (level 2), the memory the effective context needs and how that fits this PC.
 */
export function buildInstalled(
  model: ScannedFile,
  projector: ScannedFile | undefined,
  origin: LlmOrigin | undefined,
  context: InstalledContext,
): LlmInstalled {
  const { file } = model;
  const facts = factsOf(model.header);
  const profile = profileOf(facts?.architecture);
  const overrides = context.overrides[file.id] ?? {};
  const effective = effectiveParams(profile, overrides);
  const gpuLayers = gpuLayersOf(overrides.gpuLayers, facts?.blockCount);
  const gpuShare =
    gpuLayers === undefined || facts?.blockCount === undefined || facts.blockCount === 0
      ? undefined
      : gpuLayers / facts.blockCount;
  const needMb = estimateNeedMb({
    modelBytes: file.bytes,
    projectorBytes: projector?.file.bytes ?? 0,
    facts,
    context: effective.context,
    gpuShare,
  });
  return {
    id: file.id,
    name: nameOf(file.id, facts, origin),
    quant: quantOf(file.id),
    bytes: file.bytes,
    vision: projector !== undefined,
    profile: profile.id,
    recommended: recommendedParams(profile),
    overrides,
    effective,
    needMb,
    fit: fitTier({ needMb, gpuTotalMb: context.gpuTotalMb, ramTotalMb: context.ramTotalMb }),
    contexts: offeredContexts({
      modelBytes: file.bytes,
      projectorBytes: projector?.file.bytes ?? 0,
      facts,
      gpuShare,
      current: effective.context,
      gpuTotalMb: context.gpuTotalMb,
      ramTotalMb: context.ramTotalMb,
    }),
    readOnly: file.root.readOnly,
    ...optionalParts(model, projector, origin),
  };
}
