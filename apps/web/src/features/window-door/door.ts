import { UI_COMMAND_MAX_AGE_MS } from '@onart/contracts';

import type { FrameId, StudioEvent, UiCommand, UiResult } from '@onart/contracts';

/** The `ui.command` event as the stream delivers it. */
export type UiCommandEnvelope = Extract<StudioEvent, { type: 'ui.command' }>;

/** What the gate needs of the page. */
export interface DoorPorts {
  /** This window is on the PC itself (`isLoopbackHost`): another device's window never acts. */
  onPc: () => boolean;
  /** The anonymous session is on screen, or the page cannot yet tell: the window acts on nothing. */
  busy: () => boolean;
  /** The time now (ms). */
  now: () => number;
  /** Runs the command. */
  run: (command: UiCommand) => Promise<UiResult>;
  /** Whether an agent may name these frames: every one is readable and none is the anonymous session's. */
  allowed: (ids: readonly FrameId[]) => Promise<boolean>;
  /** Sends the answer (`ui.reply`). */
  reply: (id: string, result: UiResult) => Promise<void>;
}

/** The ids of frames a command names, for the gate to judge before anything moves. */
function framesNamedBy(command: UiCommand): FrameId[] {
  if (command.kind === 'show') {
    const { frame, select, compare } = command.show;
    return [...(frame === undefined ? [] : [frame]), ...(select ?? []), ...(compare ?? [])];
  }
  if (command.kind === 'fill') {
    const { from, refine, init, refs } = command.fill;
    const named = [from, refine, init, ...(refs ?? [])];
    return named.filter((id): id is FrameId => id?.startsWith('frm_') === true);
  }
  return [];
}

/** How many command ids the gate remembers having answered: a stream that delivers one twice acts once. */
const REMEMBERED = 50;

/**
 * The gate every `ui.command` passes: a window that is not on the PC says nothing and does nothing; a command older than
 * {@link UI_COMMAND_MAX_AGE_MS} (a stream that resumed) is not acted on; the anonymous session on screen answers `busy` and no other
 * word; a frame the session owns, or one that cannot be read, is `not-found`. Then the command runs and its answer goes back.
 * Returns the function the event stream calls with each `ui.command` event.
 */
export function createDoor(ports: DoorPorts): (event: UiCommandEnvelope) => Promise<void> {
  const answered: string[] = [];
  return async (event) => {
    const { id, command } = event.data;
    if (!ports.onPc() || answered.includes(id)) {
      return;
    }
    if (ports.now() - Date.parse(event.at) > UI_COMMAND_MAX_AGE_MS) {
      return;
    }
    answered.push(id);
    answered.splice(0, Math.max(0, answered.length - REMEMBERED));
    let result: UiResult;
    if (ports.busy()) {
      result = { done: false, reason: 'busy' };
    } else if (!(await ports.allowed(framesNamedBy(command)))) {
      result = { done: false, reason: 'not-found', result: { why: 'no such frame' } };
    } else {
      result = await ports.run(command).catch((): UiResult => ({
        done: false,
        reason: 'refused',
        result: { why: 'the window failed' },
      }));
    }
    // a reply that cannot be sent leaves the caller to its own timeout (`no-window`); nothing else is lost
    await ports.reply(id, result).catch(() => undefined);
  };
}
