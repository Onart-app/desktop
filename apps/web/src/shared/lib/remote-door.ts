import { w } from '../i18n/index.ts';

import type { RemoteRight, RemoteRights } from '@onart/contracts';

/** Whether a door is open to this device, and when it is not, the tooltip that says why. */
export interface DoorState {
  open: boolean;
  /** Why the door is shut (the tooltip of every disabled door); undefined while it is open. */
  reason: string | undefined;
}

/**
 * The door of a right on this device: this PC is never held (a loopback window meets no right); another device meets the door open
 * while its right is on, and shut with the reason otherwise. The server refuses the same calls (`remoteDoorOf`), so this only draws the truth.
 */
export function doorOf(right: RemoteRight, rights: RemoteRights, onPc: boolean): DoorState {
  const open = onPc || rights[right];
  return { open, reason: open ? undefined : w().web.shared.lib.remoteDoor.rightOff };
}
