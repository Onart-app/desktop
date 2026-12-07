import { factKeyOf } from '../domain/decoders.ts';

import type { DecoderFactsRead } from '../domain/decoders.ts';
import type { EngineLatent } from '../../engines/index.ts';

/** One remembered fact: the weight file (its `factKeyOf`) and what the engine said of its latents. */
export interface StoredDecoderFact extends EngineLatent {
  readonly file: string;
}

/** Where the facts are kept between runs (infra: one small JSON file). */
export interface DecoderFactStore {
  /** The facts last saved, oldest first; none when nothing was saved or the file is unreadable. */
  load(): Promise<readonly StoredDecoderFact[]>;
  save(facts: readonly StoredDecoderFact[]): Promise<void>;
}

/** The most files whose facts are kept: the oldest go first, so the cache stays small (an unlimited run of file names would not). */
export const DECODER_FACTS_KEPT = 64;

/** What the studio has learned of the latents of held models, per weight file. */
export interface DecoderFacts extends DecoderFactsRead {
  /**
   * Remembers what the engine reported for `file`. A fact already known unchanged writes nothing; a new or changed one is saved behind
   * the call, and the oldest beyond {@link DECODER_FACTS_KEPT} are dropped.
   */
  note(file: string, latent: EngineLatent): void;
}

/** What {@link makeDecoderFacts} needs. */
export interface DecoderFactsDeps {
  store: DecoderFactStore;
  /** A save that failed: the fact stays in memory and is saved with the next change. */
  onSaveError?: ((error: unknown) => void) | undefined;
}

const same = (a: EngineLatent, b: EngineLatent): boolean =>
  a.decoder === b.decoder && a.rgb === b.rgb && a.factor === b.factor;

/**
 * The facts the engine reported about held models' latent formats, kept per weight file in one bounded cache that survives a restart,
 * so a model's decoder is known before it is loaded again. Reads are synchronous; a write runs behind the call, one at a time.
 */
export async function makeDecoderFacts(deps: DecoderFactsDeps): Promise<DecoderFacts> {
  const kept = new Map<string, EngineLatent>();
  for (const { file, ...latent } of (await deps.store.load()).slice(-DECODER_FACTS_KEPT)) {
    kept.set(file, latent);
  }
  let saving = false;
  let changed = false;
  /** Saves what is kept; a change that arrives during a save is saved right after it, once, so a burst of notes writes twice at most. */
  const save = async (): Promise<void> => {
    changed = true;
    if (saving) {
      return;
    }
    saving = true;
    while (changed) {
      changed = false;
      try {
        await deps.store.save([...kept].map(([file, latent]) => ({ file, ...latent })));
      } catch (error) {
        deps.onSaveError?.(error);
      }
    }
    saving = false;
  };
  return {
    of: (file) => kept.get(factKeyOf(file)),
    note: (file, latent) => {
      const key = factKeyOf(file);
      const known = kept.get(key);
      if (known !== undefined && same(known, latent)) {
        return;
      }
      kept.delete(key);
      kept.set(key, { decoder: latent.decoder, rgb: latent.rgb, factor: latent.factor });
      for (const old of [...kept.keys()].slice(0, Math.max(0, kept.size - DECODER_FACTS_KEPT))) {
        kept.delete(old);
      }
      void save();
    },
  };
}
