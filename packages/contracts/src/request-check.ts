import { z } from 'zod';

import { advancedBounds, modeInputs } from './manifest.ts';
import { SIZE_WITH_ASPECT_MESSAGE } from './request.ts';
import { largestAreaSide } from './size-at-area.ts';

import type { Manifest, ManifestMode, ModeInputs } from './manifest.ts';
import type { Advanced, Aspect, GenerationRequest, LoraUse } from './request.ts';

/** Why a request does not fit a manifest; each one rejects the request (UNSUPPORTED_BY_MODEL). */
export const REQUEST_ISSUE_CODES = [
  'model-mismatch',
  'unknown-mode',
  'prompt-missing',
  'refs-count',
  'image-count',
  'image-not-taken',
  'init-missing',
  'init-not-taken',
  'mask-missing',
  'mask-not-taken',
  'detail-not-taken',
  'remove-not-taken',
  'strength-not-taken',
  'unknown-profile',
  'size-out-of-limits',
  'size-with-explicit-aspect',
  'advanced-not-taken',
  'advanced-out-of-range',
  'loras-not-taken',
  'mode-takes-no-lora',
  'loras-too-many',
  'lora-strength-out-of-range',
] as const;

/** One mismatch between a request and a manifest, with the request field it points at. */
export const RequestIssueSchema = z.strictObject({
  code: z.enum(REQUEST_ISSUE_CODES),
  path: z.array(z.union([z.string(), z.int()])),
  message: z.string().min(1),
});
/** One mismatch between a request and a manifest. */
export type RequestIssue = z.infer<typeof RequestIssueSchema>;

/**
 * Checks a schema-valid request against the adapter's manifest: the model and mode exist,
 * the prompt is there unless the mode takes none, ref / init / mask / strength fit the mode, the profile is declared, an explicit size fits
 * the limits, `advanced` fits the declared ranges (a range that can change shapes the slider only: steps and cfg go to the engine's bound, `advancedBounds`), and LoRAs fit the `loras` block.
 * Returns every issue (empty = fits). What the model merely handles worse — a negative at
 * cfg 1, transparency, a knob it no longer takes (a stored request's, made for another graph) — is a resolver warning in core, not an issue here.
 */
export function validateRequest(request: GenerationRequest, manifest: Manifest): RequestIssue[] {
  if (request.model !== manifest.id) {
    return [
      issue(
        'model-mismatch',
        ['model'],
        `Manifest is ${manifest.id}, request asks ${request.model}`,
      ),
    ];
  }
  const mode = manifest.modes[request.mode];
  if (mode === undefined) {
    const known = Object.keys(manifest.modes).join(', ');
    return [
      issue(
        'unknown-mode',
        ['mode'],
        `${manifest.label} has no mode ${request.mode} (has ${known})`,
      ),
    ];
  }
  return [
    ...checkPrompt(request, mode, request.mode),
    ...checkInputs(request, modeInputs(mode), request.mode),
    ...checkProfile(request.profile, manifest),
    ...checkAspect(request.aspect, manifest),
    ...checkSizeAspect(request),
    ...checkAdvanced(request.advanced, manifest),
    ...(mode.loras === false && (request.loras?.length ?? 0) > 0
      ? [issue('mode-takes-no-lora', ['loras'], `Mode ${request.mode} takes no LoRAs`)]
      : checkLoras(request.loras, manifest)),
  ];
}

function issue(
  code: RequestIssue['code'],
  path: RequestIssue['path'],
  message: string,
): RequestIssue {
  return { code, path, message };
}

/** What a refusal for a missing prompt adds: the way out for an area edit. */
export const PROMPT_MISSING_HINT = 'a mask with painted areas runs without one';

/**
 * Whether a request edits an area: a mode that takes a mask, given one. Each kind of painted area has its default text, so such a
 * request needs no prompt. The one rule `validateRequest` and the retarget of a stored request both read.
 */
export const editsAnArea = (takesMask: boolean, given: { readonly mask?: unknown }): boolean =>
  takesMask && given.mask !== undefined;

/** An empty prompt fits a mode that says so (`prompt: 'optional'`: a graph with no text to write) and an area edit. */
function checkPrompt(request: GenerationRequest, mode: ManifestMode, name: string): RequestIssue[] {
  return request.prompt.trim() === '' &&
    mode.prompt !== 'optional' &&
    !editsAnArea(modeInputs(mode).mask, request)
    ? [
        issue(
          'prompt-missing',
          ['prompt'],
          `The prompt is empty, and mode ${name} needs one (${PROMPT_MISSING_HINT})`,
        ),
      ]
    : [];
}

function checkInputs(request: GenerationRequest, inputs: ModeInputs, mode: string): RequestIssue[] {
  const issues: RequestIssue[] = [];
  const refCount = request.refs?.length ?? 0;
  if (refCount < inputs.refs.min || refCount > inputs.refs.max) {
    const range = `${String(inputs.refs.min)}..${String(inputs.refs.max)}`;
    issues.push(
      issue('refs-count', ['refs'], `Mode ${mode} takes ${range} refs, got ${String(refCount)}`),
    );
  }
  issues.push(...checkNamedImages(request.images, inputs.images, mode));
  issues.push(...presence('init', request.init !== undefined, inputs.init, mode));
  issues.push(...checkAreaInputs(request, inputs, mode));
  if (request.strength !== undefined && inputs.strength === undefined) {
    issues.push(issue('strength-not-taken', ['strength'], `Mode ${mode} takes no strength`));
  }
  return issues;
}

/**
 * The mask and what is painted in it against the mode. Detail areas are cut from a start image and painted in a mask: a mode that
 * takes a start image takes that mask too. Remove areas are repainted like an area edit: a mode that takes a mask.
 */
function checkAreaInputs(
  request: GenerationRequest,
  inputs: ModeInputs,
  mode: string,
): RequestIssue[] {
  const detailed = request.detail !== undefined;
  const issues: RequestIssue[] = [];
  if (detailed && !inputs.init) {
    issues.push(
      issue('detail-not-taken', ['detail'], `Mode ${mode} takes no start image: no detail areas`),
    );
  }
  if (request.remove !== undefined && !inputs.mask) {
    issues.push(
      issue('remove-not-taken', ['remove'], `Mode ${mode} takes no mask to edit: no remove areas`),
    );
  }
  issues.push(
    ...presence('mask', request.mask !== undefined, inputs.mask || (detailed && inputs.init), mode),
  );
  return issues;
}

/** The request's named pictures against the mode's named inputs: one the mode lacks is not taken, a count outside `min..max` (an absent one counts 0) is wrong. */
function checkNamedImages(
  given: GenerationRequest['images'],
  declared: ModeInputs['images'],
  mode: string,
): RequestIssue[] {
  const issues = Object.keys(given ?? {})
    .filter((name) => !Object.hasOwn(declared, name))
    .map((name) =>
      issue('image-not-taken', ['images', name], `Mode ${mode} takes no image input ${name}`),
    );
  for (const [name, { min, max }] of Object.entries(declared)) {
    const count = given?.[name]?.length ?? 0;
    if (count < min || count > max) {
      const range = `${String(min)}..${String(max)}`;
      issues.push(
        issue(
          'image-count',
          ['images', name],
          `Mode ${mode} takes ${range} pictures of ${name}, got ${String(count)}`,
        ),
      );
    }
  }
  return issues;
}

function presence(
  field: 'init' | 'mask',
  given: boolean,
  required: boolean,
  mode: string,
): RequestIssue[] {
  if (required && !given) {
    return [
      issue(
        `${field}-missing`,
        [field],
        `Mode ${mode} needs ${field === 'init' ? 'an init image' : 'a mask'}`,
      ),
    ];
  }
  if (!required && given) {
    return [issue(`${field}-not-taken`, [field], `Mode ${mode} takes no ${field}`)];
  }
  return [];
}

function checkProfile(profile: string | undefined, manifest: Manifest): RequestIssue[] {
  if (profile === undefined || Object.hasOwn(manifest.profiles, profile)) {
    return [];
  }
  const known = Object.keys(manifest.profiles).join(', ');
  return [
    issue(
      'unknown-profile',
      ['profile'],
      `${manifest.label} has no profile ${profile} (has ${known})`,
    ),
  ];
}

function checkAspect(aspect: Aspect | undefined, manifest: Manifest): RequestIssue[] {
  const limits = manifest.limits;
  if (aspect === undefined || typeof aspect === 'string' || limits === undefined) {
    return [];
  }
  const sides = [aspect.width, aspect.height];
  if (!sides.every((side) => side >= limits.minSide && side <= limits.maxSide)) {
    const range = `${String(limits.minSide)}..${String(limits.maxSide)}`;
    return [issue('size-out-of-limits', ['aspect'], `Each side must be within ${range} px`)];
  }
  if (limits.maxPixels !== undefined && aspect.width * aspect.height > limits.maxPixels) {
    return [
      issue(
        'size-out-of-limits',
        ['aspect'],
        `The frame must hold at most ${String(limits.maxPixels)} px (a square of ${String(largestAreaSide(limits))} px)`,
      ),
    ];
  }
  return [];
}

/** `size` (the area) and an explicit width × height both set the pixels: one of them. */
function checkSizeAspect(request: Pick<GenerationRequest, 'size' | 'aspect'>): RequestIssue[] {
  return request.size !== undefined && typeof request.aspect === 'object'
    ? [issue('size-with-explicit-aspect', ['size'], SIZE_WITH_ASPECT_MESSAGE)]
    : [];
}

function checkAdvanced(advanced: Advanced | undefined, manifest: Manifest): RequestIssue[] {
  const issues: RequestIssue[] = [];
  const declared = manifest.advanced ?? {};
  for (const key of ['steps', 'cfg'] as const) {
    issues.push(...checkRange(key, advanced?.[key], declared[key], manifest.label));
  }
  for (const key of ['sampler', 'scheduler'] as const) {
    const value = advanced?.[key];
    if (value !== undefined && !(declared[key] ?? []).includes(value)) {
      issues.push(
        issue(
          'advanced-not-taken',
          ['advanced', key],
          `${manifest.label} offers no ${key} ${value}`,
        ),
      );
    }
  }
  return issues;
}

function checkRange(
  key: 'steps' | 'cfg',
  value: number | undefined,
  range: readonly number[] | undefined,
  label: string,
): RequestIssue[] {
  if (value === undefined) {
    return [];
  }
  const [min, max] = range ?? [];
  if (min === undefined || max === undefined) {
    return [issue('advanced-not-taken', ['advanced', key], `${label} exposes no ${key}`)];
  }
  // The declared range shapes the slider only: a value that can change goes up to the engine's bound, a fixed one is that value.
  const bounds = advancedBounds(key, [min, max]);
  if (value < bounds.min || value > bounds.max) {
    const text = `${String(bounds.min)}..${String(bounds.max)}`;
    return [issue('advanced-out-of-range', ['advanced', key], `${key} must be within ${text}`)];
  }
  return [];
}

function checkLoras(loras: LoraUse[] | undefined, manifest: Manifest): RequestIssue[] {
  if (loras === undefined || loras.length === 0) {
    return [];
  }
  const block = manifest.loras;
  if (block === undefined) {
    return [issue('loras-not-taken', ['loras'], `${manifest.label} takes no LoRAs`)];
  }
  const issues: RequestIssue[] = [];
  if (loras.length > block.max) {
    issues.push(
      issue(
        'loras-too-many',
        ['loras'],
        `${manifest.label} takes at most ${String(block.max)} LoRAs`,
      ),
    );
  }
  const { min, max } = block.strength;
  loras.forEach((lora, index) => {
    if (lora.strength !== undefined && (lora.strength < min || lora.strength > max)) {
      const text = `${String(min)}..${String(max)}`;
      issues.push(
        issue(
          'lora-strength-out-of-range',
          ['loras', index, 'strength'],
          `Strength must be within ${text}`,
        ),
      );
    }
  });
  return issues;
}
