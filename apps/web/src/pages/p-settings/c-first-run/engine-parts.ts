import { w } from '../../../shared/i18n/index.ts';

import type { PartFact, PartState } from './local-install-view.ts';
import type {
  EnvironmentEngine,
  EnvironmentStatus,
  InstallBytes,
  LlamaEngine,
} from '@onart/contracts';

/** How far a run is, 0 to 1: the bytes it knows so far, else nothing. */
const fractionOf = (bytes: InstallBytes | undefined): number =>
  bytes === undefined || bytes.total === 0 ? 0 : Math.min(1, bytes.done / bytes.total);

/** Where ComfyUI stands and how far its install is; `waits` is a press of its install that waits for the other engine's run. */
function comfyOf(
  status: EnvironmentStatus,
  waits: boolean,
): { state: PartState; fraction: number } {
  switch (status.state) {
    case 'installed':
    case 'needs-sync':
      return { state: 'installed', fraction: 0 };
    case 'installing':
      return { state: 'running', fraction: fractionOf(status.bytes) };
    case 'failed':
      return { state: 'failed', fraction: 0 };
    case 'not-installed':
      return { state: waits ? 'queued' : 'missing', fraction: 0 };
  }
}

/** Where llama.cpp stands; `updating` is its fetch (an update or the first download alike). */
function llamaOf(llama: LlamaEngine, waits: boolean): { state: PartState; fraction: number } {
  switch (llama.state) {
    case 'supplied':
      return { state: 'installed', fraction: 0 };
    case 'updating':
      return { state: 'running', fraction: fractionOf(llama.bytes) };
    case 'failed':
      return { state: 'failed', fraction: 0 };
    case 'not-supplied':
      return { state: waits ? 'queued' : 'missing', fraction: 0 };
  }
}

/**
 * The two engines as parts of the first screen, from the studio's status: each one's state, how far it is and what it weighs (the pins' own
 * figure; null when the pins do not hold it for this PC). `waiting` is the engine whose press waits its turn behind the other's run. llama.cpp is left out
 * of a status that does not report it.
 */
export function enginePartsOf(
  status: EnvironmentStatus,
  waiting: EnvironmentEngine | null,
): PartFact[] {
  const names = w().web.pages.pSettings.firstRun.engineNames;
  const comfy = comfyOf(status, waiting === 'comfy');
  const parts: PartFact[] = [
    { id: 'comfy', name: names.comfy, bytes: status.download?.comfy ?? null, ...comfy },
  ];
  if (status.llama !== undefined) {
    parts.push({
      id: 'llama',
      name: names.llama,
      bytes: status.download?.llama ?? null,
      ...llamaOf(status.llama, waiting === 'llama'),
    });
  }
  return parts;
}
