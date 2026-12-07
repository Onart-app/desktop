import { loadEngineObjectInfo } from '@onart/comfy-template';
import { hasGgufTwins } from '@onart/contracts';
import { makeNodeProbe, readNodeList } from '@onart/infra';

import { engineHomeOf } from './engine-home.ts';

import type { StudioConfig } from './config.ts';
import type { RuntimeLayout } from './runtime-layout.ts';
import type { EngineRegistry, EventBus } from '@onart/core';
import type { EngineNodeList, NodeProbe } from '@onart/infra';

/** The list that ships with the app, named by the engine version it was captured on. */
export const bundledNodeList = async (): Promise<EngineNodeList> => {
  const info = await loadEngineObjectInfo();
  return { id: `bundled.${info.comfyui}`, info };
};

/**
 * What the engine installed in `home` can do: its own node list, captured when it was installed or synced, else the list that
 * ships with the app. The one reader of both the loader table and the catalog's refresh, so a new model needs no new app: the list
 * follows the engine, and an engine moved or rolled back brings its list with its home. A home with no list yet (an install from
 * before the capture, or one whose capture failed) reads the shipped one.
 */
export async function engineNodeList(home: string): Promise<EngineNodeList> {
  return (await readNodeList(home)) ?? (await bundledNodeList());
}

/** How soon a flag reader looks at the home's node list again; a read of an unchanged file is one `stat`. */
const GGUF_LOOK_MS = 2000;

/**
 * Whether the engine in use has the GGUF node pack (its node list names every twin loader), read at each call from the home then in
 * use: a call answers what the last look saw and, when the look is old, starts the next one, so a home that gains the pack (an install, a
 * switch of the engine's folder) opens its GGUF files with no restart. `changed` is told when the answer moves, so the rows are read
 * again. Never throws: a list that cannot be read counts as no pack. Once `stopping` is aborted (the studio's stop aborts it before the
 * database closes) no look starts and one still running tells nothing, so no late `changed` reaches a closed studio. `now` is the
 * clock and `read` what reads a home's list; a test replaces either.
 */
export function makeGgufFlag(
  home: () => string,
  changed: () => void,
  options: NodeListFlagOptions = {},
): () => boolean {
  return makeNodeListFlag(hasGgufTwins, home, changed, options);
}

/** What a node-list flag reads with: the clock, the studio's stop and the reader of a home's list. */
interface NodeListFlagOptions {
  readonly now?: () => number;
  readonly stopping?: AbortSignal;
  readonly read?: (home: string) => Promise<EngineNodeList>;
  /** Asked when the home's list says no: whether the running engine of that home has the node (a list captured before the pack's last sync may lack a class the engine has). */
  readonly ask?: (home: string) => Promise<boolean>;
}

/**
 * Whether the engine in use has what `has` asks of its node list, read as {@link makeGgufFlag} reads its answer (the one flag
 * mechanism: a look at the home's list at most every {@link GGUF_LOOK_MS}, `changed` told when the answer moves, nothing after the stop).
 */
function makeNodeListFlag(
  has: (info: EngineNodeList['info']) => boolean,
  home: () => string,
  changed: () => void,
  { now = Date.now, stopping, read = engineNodeList, ask }: NodeListFlagOptions = {},
): () => boolean {
  let seen: { readonly home: string; readonly has: boolean } | undefined;
  let at = Number.NEGATIVE_INFINITY;
  let looking = false;
  const look = (where: string): void => {
    looking = true;
    at = now();
    void read(where)
      .then(({ info }) => has(info))
      .catch(() => false)
      .then((found) => (found || ask === undefined ? found : ask(where)))
      .catch(() => false)
      .then((found) => {
        const before = seen?.home === where && seen.has;
        seen = { home: where, has: found };
        looking = false;
        if (before !== found && stopping?.aborted !== true) {
          changed();
        }
      });
  };
  return () => {
    const where = home();
    if (
      stopping?.aborted !== true &&
      !looking &&
      (seen?.home !== where || now() - at >= GGUF_LOOK_MS)
    ) {
      look(where);
    }
    return seen?.home === where && seen.has;
  };
}

/**
 * The flag of the studio's live settings: the home in use is read at each call (`engineHomeOf` over the live config) and a move of the
 * answer is published as `models.catalog-changed`. The one place that builds it, for the hub and for the model files of his own.
 */
export const ggufFlagOf = (live: LiveEngine): (() => boolean) =>
  makeGgufFlag(
    () => engineHomeOf(live.settings.config(), live.layout),
    () => {
      live.bus.publish({ type: 'models.catalog-changed', data: {} });
    },
    { stopping: live.stopping },
  );

/** What a flag of the studio's live engine reads: the settings, the layout, the bus it tells and the studio's stop. */
interface LiveEngine {
  readonly settings: { readonly config: () => StudioConfig };
  readonly layout: RuntimeLayout;
  readonly bus: Pick<EventBus, 'publish'>;
  /** Aborted by the studio's stop: the flag publishes nothing after it. */
  readonly stopping: AbortSignal;
}

/** The node class of our pack that runs the nobg cut-outs. */
const NOBG_NODE = 'OnartNobgCutout';

/**
 * Whether the engine in use has our nobg cut-out node: its home's node list says so, or the running engine itself did (the engine
 * is asked once a start, as the skip node is, so an engine installed before the node reads it after the pack's start sync, while
 * its captured list still lacks it). What the engine said holds for its home, which the pack's files stay in. A move of the answer
 * is told to `changed`.
 */
export function makeNobgFlag(
  home: () => string,
  changed: () => void,
  engine: { readonly port: () => number | undefined; readonly probe: NodeProbe },
  options: NodeListFlagOptions = {},
): () => boolean {
  let learned: string | undefined;
  const ask = async (where: string): Promise<boolean> => {
    if (learned === where) {
      return true;
    }
    const port = engine.port();
    if (port !== undefined && (await engine.probe.has(port))) {
      learned = where;
    }
    return learned === where;
  };
  return makeNodeListFlag((info) => Object.hasOwn(info.specs, NOBG_NODE), home, changed, {
    ...options,
    ask,
  });
}

/**
 * Whether the engine in use has our nobg cut-out node, as {@link ggufFlagOf} reads the GGUF pack, and from the running engine
 * (`port`, the engine's port while it is ready); a move of the answer is published as `helpers.hub`, so the catalog's rows (a nobg file
 * reads `engine-unreadable` while the node is missing) are read again.
 */
export const nobgFlagOf = (
  live: LiveEngine & { readonly port: () => number | undefined },
): (() => boolean) =>
  makeNobgFlag(
    () => engineHomeOf(live.settings.config(), live.layout),
    () => {
      live.bus.publish({ type: 'helpers.hub', data: { what: 'list' } });
    },
    { port: live.port, probe: makeNodeProbe(NOBG_NODE) },
    { stopping: live.stopping },
  );

/** The port of the studio's ComfyUI while it is ready, else `undefined`. */
export const runningPortOf = (registry: Pick<EngineRegistry, 'get'>): number | undefined => {
  const status = registry.get('comfy')?.engine.state();
  return status?.state === 'ready' ? status.port : undefined;
};
