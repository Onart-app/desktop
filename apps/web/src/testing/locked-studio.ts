import type { AccessApi, StudioClient, UnlockOutcome } from '../shared/api/index.ts';

/** Whether a fake studio holds this device at the door, and what its guard page has been asked. */
export interface DoorState {
  /** While true every procedure of the wrapped client is refused `UNAUTHORIZED`, as the studio does without a device session. */
  locked: boolean;
}

/** The error a refused call rejects with: oRPC's own `UNAUTHORIZED`. */
const unauthorized = (): Error =>
  Object.assign(new Error('Unauthorized'), { code: 'UNAUTHORIZED', status: 401 });

/**
 * `client` behind a door: every procedure, the event stream included, rejects `UNAUTHORIZED` while `state.locked`, and
 * answers as `client` does once it is false. The shape (nested groups) is kept, so the query utilities work on it.
 */
export function lockClient(client: StudioClient, state: DoorState): StudioClient {
  const wrap = (node: object): object =>
    new Proxy(node, {
      get: (target, key, receiver) => {
        const value: unknown = Reflect.get(target, key, receiver);
        if (typeof value === 'function') {
          return (...args: unknown[]) =>
            state.locked
              ? Promise.reject(unauthorized())
              : (value as (...a: unknown[]) => unknown)(...args);
        }
        return typeof value === 'object' && value !== null ? wrap(value) : value;
      },
    });
  return wrap(client) as StudioClient;
}

/** The guard page's two calls over a fake door. */
export interface FakeAccess extends AccessApi {
  /** The passwords sent, in order. */
  tries: string[];
  /** The outcomes the next unlocks answer, one each; once empty, `password` opens the door and anything else is wrong. */
  script: UnlockOutcome[];
  /** The password that opens the door (unless a scripted outcome comes first). */
  password: string;
  /** How many times the page asked whether it is held. */
  statusCalls: number;
}

/** A fake of the two open calls over `state`: a right password unlocks the door, the others are wrong, `script` overrides. */
export function fakeAccess(state: DoorState, password = 'hunter22'): FakeAccess {
  const access: FakeAccess = {
    tries: [],
    script: [],
    password,
    statusCalls: 0,
    status: () => {
      access.statusCalls += 1;
      return Promise.resolve({ locked: state.locked });
    },
    unlock: (given) => {
      access.tries.push(given);
      const scripted = access.script.shift();
      if (scripted !== undefined) {
        return Promise.resolve(scripted);
      }
      if (given === access.password) {
        state.locked = false;
        return Promise.resolve({ ok: true });
      }
      return Promise.resolve({ ok: false, reason: 'wrong-password' });
    },
  };
  return access;
}
