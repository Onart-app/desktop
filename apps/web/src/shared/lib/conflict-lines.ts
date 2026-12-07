import { w } from '../i18n/index.ts';

const words = () => w().web.shared.lib.conflictLines;

/** The `CONFLICT` reasons a frame or project call may meet, each with the key of its line in the tree. */
const REASON_KEYS = {
  'in-use': 'inUse',
  busy: 'busy',
  moving: 'moving',
  unreachable: 'unreachable',
  unsettled: 'unsettled',
  unreadable: 'unreadable',
  reachable: 'reachable',
  anonymous: 'anonymous',
} as const;

/** The line for a `CONFLICT` reason (`in-use`, `busy`, `moving`, `unreachable`, `unreadable`, `unsettled`, `reachable`, `anonymous`), or undefined for any other. */
export function conflictLine(reason: string | null): string | undefined {
  return reason !== null && Object.hasOwn(REASON_KEYS, reason)
    ? words()[REASON_KEYS[reason as keyof typeof REASON_KEYS]]
    : undefined;
}
