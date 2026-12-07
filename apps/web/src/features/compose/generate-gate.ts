import { w } from '../../shared/i18n/index.ts';
import { noEngine, readinessText } from '../../entities/environment/index.ts';
import { creditWords, useEngineAct } from '../../shared/lib/index.ts';
import { modelNeedsPicture } from './mode.ts';

import type { CreditState } from '@onart/contracts';
import type { Readiness } from '../../entities/environment/index.ts';
import type { EngineAct } from '../../shared/lib/index.ts';

/** What {@link generateGateOf} reads: plain facts of the panel, gathered by the caller. */
export interface GenerateGateFacts {
  /** The backend does not answer. */
  lost: boolean;
  /** A frame has a project to go to (the view's, or the last one on screen). */
  ready: boolean;
  /** The draft's model is not listed while others are (`Composer.away`): nothing can be sent for it until it is back. */
  away: boolean;
  /** The model has no mode until a picture is set (`needsPicture`). */
  needsPicture: boolean;
  /** The model's files on their way, said with their percent, or null. */
  fetching: string | null;
  /** What stands between the engine and a frame (`useReadiness`). */
  readiness: Readiness;
  /** What the memory says of the panel's model (`modelHintOf`), or null. */
  modelHint: string | null;
  /** The project a frame goes to when the view has none, or null when the view's own is used. */
  borrowed: string | null;
  /** This device is the PC: only there the engine and the model files are fetched. */
  onPc: boolean;
  /** Why another device may not generate: the right «Генерувати й правити кадри» is off on the PC (`doorOf`); absent or null while it may. */
  held?: string | null | undefined;
  /** The act that fits this PC (`engineActFor`); absent reads the tier the studio last said (`useEngineAct`). */
  act?: EngineAct | undefined;
  /** The state of credit and limits the request stands in (`costViewOf`): the monthly limit would be passed, or cannot be judged for lack of a price; absent or null while it is neither. */
  credit?: CreditState | null | undefined;
}

/** The button of «Згенерувати»: whether it takes a press, and what its tooltip says. */
export interface GenerateGate {
  disabled: boolean;
  hint: string;
  /** What the press offers for a missing engine: the download, or the servers for a PC with no video card; null where the engine is not what is missing. */
  act: EngineAct | null;
}

/** The readiness kinds whose one way out is a download or the catalog, which only the PC starts. */
const FETCHED: ReadonlySet<Readiness['kind']> = new Set([
  'engine-absent',
  'engine-failed',
  'files-missing',
  'no-model',
]);

/** Whether the readiness waits on something only the PC fetches: a file of his own that is gone is nobody's to fetch. */
const isFetched = (readiness: Readiness): boolean =>
  FETCHED.has(readiness.kind) && !(readiness.kind === 'files-missing' && readiness.local);

/** The words of what a send is waiting for, with the PC-only mark where another device cannot fetch it. */
function fetchedWords(readiness: Readiness, onPc: boolean, act: EngineAct): string | null {
  if (noEngine(readiness) && act === 'connect-server') {
    // a PC with no video card: the fact is what this PC does, and the press offers the servers
    return w().web.entities.environment.hardware.titleNone;
  }
  const said =
    readiness.kind === 'engine-installing'
      ? w().web.shared.lib.engineWords.engineInstalling
      : readinessText(readiness);
  return said !== null && !onPc && isFetched(readiness) ? w().common.withPcOnly(said) : said;
}

/** What a state of credit and limits says in the tooltip and whether it stops the press: the monthly limit would be passed, or cannot be judged. */
function creditGate(state: CreditState | null | undefined): {
  cause: string | null;
  stops: boolean;
} {
  return state === undefined || state === null
    ? { cause: null, stops: false }
    : { cause: creditWords(state).text, stops: true };
}

/**
 * Whether «Згенерувати» can start now, and the reason in its tooltip, first cause first: the right is off for this device, the backend is lost, no project, the model needs a picture (a press only shakes), the
 * engine is being installed (disabled: nothing to press yet), the model's files on their way, then what a press would still fix on the PC — the engine, the model's files
 * or the model itself missing keep their one-press offer, the tooltip saying it first; another device cannot fetch, so it is disabled there with «Лише з ПК» — then
 * the model out of memory, then the project a frame borrows. The press at the turn (Ctrl+Enter) keeps its toast for the same causes. A missing engine on a PC
 * with no video card says what the PC does, and its press offers the servers (`act`), never the download.
 */
export function generateGateOf(facts: GenerateGateFacts): GenerateGate {
  const {
    lost,
    ready,
    away,
    needsPicture,
    fetching,
    readiness,
    modelHint,
    borrowed,
    onPc,
    held = null,
    act = useEngineAct().act,
  } = facts;
  const credit = creditGate(facts.credit);
  const causes = [
    held,
    lost ? w().common.backendLost : null,
    ready ? null : w().web.shared.lib.engineWords.noProject,
    away ? w().common.modelAwayHint : null,
    needsPicture ? modelNeedsPicture() : null,
    fetching,
    fetchedWords(readiness, onPc, act),
    credit.cause,
    modelHint,
    borrowed === null ? null : w().common.intoProject(borrowed),
  ];
  const pcOnly = !onPc && isFetched(readiness);
  return {
    disabled: [
      held !== null,
      lost,
      !ready,
      away,
      readiness.kind === 'engine-installing',
      pcOnly,
      credit.stops,
    ].some(Boolean),
    hint: causes.find((cause) => cause !== null) ?? '',
    act: noEngine(readiness) ? act : null,
  };
}
