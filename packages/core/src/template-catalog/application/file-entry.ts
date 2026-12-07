import {
  withLoraBlock,
  withMissingRoles,
  withOwnSampling,
  withSignature,
  withTransparency,
} from '../domain/entry-build.ts';
import { recipeOptionsOf, withRecipes } from '../domain/recipe-modes.ts';
import { withSeedSizes, withSeedSteps } from '../domain/seed-steps.ts';
import { entryKey } from './join-entries.ts';

import type { CatalogOverlay } from '../domain/review.ts';
import type { FileSignature, ObjectInfoFixture, TemplateEntry } from '@onart/contracts';

/** What a build of one template has found out about the files of its entry; `undefined` for what could not be read. */
export interface FileFacts {
  /** Whether the VAE writes an alpha channel. */
  readonly alpha: boolean | undefined;
  /** The architecture signature of the main file. */
  readonly signature: FileSignature | undefined;
}

/** What filing an entry reads and changes of a build. */
export interface FileRun {
  readonly deps: {
    readonly overlay: CatalogOverlay;
    readonly fixture: ObjectInfoFixture;
    readonly note?: (line: string) => void;
  };
  readonly made: Map<string, TemplateEntry>;
  readonly refreshed: Map<string, TemplateEntry>;
}

/**
 * Files a made entry: a changed graph is a new version in `made`; an unchanged one keeps the stored entry and takes what it lacked,
 * the steps of its three built-in profiles by the one rule among it (`withSeedSteps`, so a model stored before the rule draws by it) and
 * the size facts (`withSeedSizes`: the slider's end and Деталь's long side). A
 * header that could not be read says nothing (`facts` undefined): the stored entry keeps the transparency and the signature it had.
 */
export function fileEntry(
  { deps, made, refreshed }: FileRun,
  previous: TemplateEntry | undefined,
  entry: TemplateEntry,
  { alpha, signature }: FileFacts,
): void {
  if (previous?.graphSha256 !== entry.graphSha256) {
    if (!made.has(entry.manifest.id)) {
      const options = recipeOptionsOf(deps, entry);
      made.set(
        entry.manifest.id,
        withRecipes(withSignature(entry, signature), deps.fixture.specs, options),
      );
    }
    return;
  }
  // an edit template built earlier in this run may have joined the stored entry as a mode: build on that one
  const base = refreshed.get(entryKey(entry)) ?? previous;
  const settled = alpha === undefined ? base : withTransparency(base, entry);
  const kept = withSignature(
    withSeedSizes(
      withSeedSteps(
        withOwnSampling(withMissingRoles(withLoraBlock(settled, entry), entry), entry),
        entry,
      ),
      entry,
    ),
    signature,
  );
  if (kept !== base) {
    refreshed.set(entryKey(entry), kept);
  }
}
