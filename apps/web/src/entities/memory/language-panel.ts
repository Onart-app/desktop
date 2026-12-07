import { w } from '../../shared/i18n/index.ts';

import type { VersionMark } from '../../shared/lib/index.ts';
import type { EnginePanel } from './engine-panel.ts';

/** The language engine's name, as the row's second line says it. */
const NAME = 'llama.cpp';

/** What the «Language» row reads of llama.cpp (the environment's `llamaLineOf`): the build, the word of its state, the mark by the build and the word's tooltip. */
export interface LanguageFacts {
  version: string | null;
  word: string | null;
  mark: VersionMark | null;
  hint: string | null;
}

/**
 * The «Language» row of the memory window's engines: the diffusion row's block with llama.cpp in it. The first line is the row's name,
 * the second «llama.cpp b12327» with the build's mark (the latest, or an update waiting), or «llama.cpp» and the word of its state
 * (not installed, updating, failed) while there is no build to show. At the right only the gear: the row has no start or stop (the model
 * rows below say what is in memory). A backend that does not answer is the line, tertiary. `null` facts (the studio has not said): the name alone.
 */
export function languagePanelOf(facts: LanguageFacts | null, ctx: { lost: boolean }): EnginePanel {
  const name = facts?.version == null ? NAME : `${NAME} ${facts.version}`;
  const own = ctx.lost ? null : facts;
  return {
    title: w().web.entities.memory.engines.language,
    icon: 'server',
    danger: false,
    tone: ctx.lost ? 'tertiary' : 'plain',
    facts: ctx.lost ? [w().common.backendLost] : own?.word == null ? [name] : [name, own.word],
    mark: own?.mark ?? null,
    foreign: null,
    exitTip: null,
    link: null,
    linkOff: null,
    bar: 'none',
    tip: own?.hint ?? '',
    button: null,
  };
}
