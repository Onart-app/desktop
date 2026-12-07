import {
  AGENT_HEADER,
  AppError,
  authorOfName,
  CALL_HEADER,
  CLIENT_HEADER,
  CONFIRMED_HEADER,
  CONFIRMED_VALUE,
  DEFAULT_REMOTE_RIGHTS,
  FramesPurgeInputSchema,
  isUserClient,
  isLoopbackHost,
  remoteDoorOf,
  RIGHT_OFF_REASON,
  SHELL_CLIENT_NAME,
  SIDE_HEADER,
  SPA_CLIENT_NAME,
} from '@onart/contracts';

import type { Author, RemoteDoor, RemoteRights, Side } from '@onart/contracts';
import type { AnonymousScope } from '../anonymous-scope.ts';
import type { Actor } from '../memory-acts.ts';
import type { Logger } from 'pino';

/** The header Tailscale Serve adds with the login of the device's user (logged, never trusted). */
const TAILSCALE_USER_HEADER = 'tailscale-user-login';

/** True for the address of a socket peer on this PC: `127.0.0.1`, `::1` or `::ffff:127.0.0.1`. */
export const isLoopbackPeer = (address: string | undefined): boolean =>
  address !== undefined && /^(?:::ffff:)?127(?:\.\d{1,3}){3}$|^::1$/i.test(address);

/**
 * The address of the connection a request came in on, from the server's per-request bindings
 * (`@hono/node-server` puts the Node request in `incoming`); undefined when there are none.
 */
export const peerOf = (env: unknown): string | undefined =>
  (env as { incoming?: { socket?: { remoteAddress?: string } } } | null | undefined)?.incoming
    ?.socket?.remoteAddress;

/** Who sends an RPC request, as the HTTP layer hands it to the procedure guard. */
export interface RpcCaller {
  /**
   * The `Host` is not loopback, Tailscale Serve sent a user login, or the connection itself does
   * not come from this PC: another device (the phone). The last reason matters since the studio
   * listens on the home network: a device there can write any `Host` it likes.
   */
  readonly remote: boolean;
  /** `Tailscale-User-Login`, when Tailscale Serve sent one (an empty header counts as none). */
  readonly user: string | undefined;
  /** The `x-onart-client` header: `web` for the SPA (the user, also from the phone), `cli` / `mcp` / … for agents. */
  readonly client: string | undefined;
  /**
   * The side the user's window shows (`x-onart-side`): `session` only from one of his clients that said so; an agent
   * is always `normal`, whatever it sends. Absent reads as `normal`.
   */
  readonly side?: Side;
  /** The `x-onart-agent` header: the author's name, as sent. */
  readonly agent?: string | undefined;
  /** The `x-onart-call` header: `channel:what:uuid`, as sent; the call log parses it. */
  readonly call?: string | undefined;
  /** The user's word for an act with no way back, `x-onart-confirmed: yes` (`needsWord`, `agent-guard.ts`). */
  readonly confirmed?: boolean;
  /**
   * Whether the request may still be served (the password gate): an open event stream asks it before each event
   * and ends when it answers no (the password was set, changed or switched off). Absent: always.
   */
  readonly stillAllowed?: (() => boolean) | undefined;
}

/**
 * The caller of a request, from its `Host` and `Tailscale-User-Login` headers. Serve keeps the
 * client's `Host` as sent, so a forged loopback `Host` alone proves nothing: Serve strips the
 * client's own login header and adds its own, so a request carrying one is remote whatever the
 * `Host` says. Tagged devices get no such header. A peer that is not on this PC (or one
 * the server cannot name) is remote too, so a forged loopback `Host` from the home network gets no
 * more than the phone's honest one.
 */
export const callerOf = (
  request: { header: (name: string) => string | undefined },
  peer: string | undefined,
): RpcCaller => {
  const user = loginOf(request);
  const remote = !isLoopbackHost(request.header('host') ?? '') || user !== undefined;
  const client = headerOf(request, CLIENT_HEADER);
  return {
    remote: remote || !isLoopbackPeer(peer),
    user,
    client,
    side:
      isUserClient(client) && headerOf(request, SIDE_HEADER) === 'session' ? 'session' : 'normal',
    agent: headerOf(request, AGENT_HEADER),
    call: headerOf(request, CALL_HEADER),
    ...(headerOf(request, CONFIRMED_HEADER) === CONFIRMED_VALUE && { confirmed: true }),
  };
};

/** A header's trimmed value; an empty header counts as none. */
const headerOf = (
  request: { header: (name: string) => string | undefined },
  name: string,
): string | undefined => {
  const value = request.header(name)?.trim();
  return value === '' ? undefined : value;
};

/** The Tailscale user of a request; an empty header counts as none. */
const loginOf = (request: { header: (name: string) => string | undefined }): string | undefined => {
  const login = request.header(TAILSCALE_USER_HEADER)?.trim();
  return login === '' ? undefined : login;
};

/** The caller the HTTP layer put in the oRPC context; anything else counts as a remote one. */
export const callerIn = (context: unknown): RpcCaller =>
  typeof context === 'object' && context !== null && 'remote' in context
    ? (context as RpcCaller)
    : { remote: true, user: undefined, client: undefined };

/** The side a call is made from: `normal` unless one of the user's clients said `session`; an agent's is always `normal`. */
export const sideIn = (context: unknown): Side => callerIn(context).side ?? 'normal';

/**
 * Who an LLM task belongs to: the user when the SPA asked, an agent for any other client. Narrower than `USER_CLIENT_NAMES` on
 * purpose: the shell and the launcher are the user's clients but make no LLM tasks, so only `web` counts as the user's author.
 */
export const llmAuthorOf = (context: unknown): 'user' | 'agent' =>
  callerIn(context).client === SPA_CLIENT_NAME ? 'user' : 'agent';

/** Whether the user's own client asks: the SPA or the tray (`shell`) are his hands; any other client is an agent. */
export const isLead = (context: unknown): boolean =>
  llmAuthorOf(context) === 'user' || callerIn(context).client === SHELL_CLIENT_NAME;

/**
 * Who asks for a memory act: the user when the SPA or the tray asks, else the agent that called (`x-onart-agent`, else its client).
 * The cause of each change names it.
 */
export const actorOf = (context: unknown): Actor => {
  if (isLead(context)) {
    return sideIn(context) === 'session' ? { kind: 'user', side: 'session' } : { kind: 'user' };
  }
  const caller = callerIn(context);
  return { kind: 'agent', by: caller.agent ?? caller.client ?? 'agent' };
};

/**
 * The author a call that names none is stamped with: nothing for the user's own clients (the core's default, `user`, stands), and
 * `agent:<name>` for any other caller, the name being `x-onart-agent`, else the client. An author the call gives stays.
 */
export const authored = <T extends { readonly author?: Author | undefined }>(
  input: T,
  context: unknown,
): T => {
  const actor = actorOf(context);
  return input.author !== undefined || actor.kind === 'user'
    ? input
    : { ...input, author: authorOfName(actor.by) ?? 'agent:agent' };
};

/**
 * Whether the caller sees the normal workspaces only: every client outside {@link USER_CLIENT_NAMES} does. The
 * anonymous session is the user's alone; the lists an agent may call leave it out.
 */
export const seesNormalOnly = (context: unknown): boolean =>
  !isUserClient(callerIn(context).client);

/**
 * The one PC-only call another device may still make: `frames.purge` of frames that are all the active anonymous
 * session's own (the session keeps no trash and its frames vanish with it, so a phone may delete them). Any other purge — `all`, a
 * frame of a normal workspace, a trashed one, one of a session that has ended (its rows are gone, so `hidden` is false) — stays
 * PC-only, and one such frame in the list refuses the whole call.
 */
const isSessionPurge = (
  procedure: string,
  input: unknown,
  scope: Pick<AnonymousScope, 'hidden'> | undefined,
): boolean => {
  const parsed = procedure === 'frames.purge' ? FramesPurgeInputSchema.safeParse(input) : null;
  return (
    scope !== undefined &&
    parsed?.success === true &&
    'ids' in parsed.data &&
    parsed.data.ids.every((id) => scope.hidden(id))
  );
};

/**
 * The refusal another device meets at `door`, or undefined: `pc` is always refused, a right only while it is off in `rights`.
 * The purge of the active session's own frames passes either way (`isSessionPurge`).
 */
const refusalOf = (
  procedure: string,
  door: RemoteDoor,
  rights: RemoteRights,
): { message: string; reason: string; details: Record<string, unknown> } | undefined => {
  if (door === 'open') {
    return undefined;
  }
  if (door === 'pc') {
    return {
      message: `${procedure} works only on the PC itself`,
      reason: 'PC-only procedure',
      details: { procedure },
    };
  }
  return rights[door]
    ? undefined
    : {
        message: `${procedure} is switched off for other devices on the PC (the right «${door}»)`,
        reason: 'right off',
        details: { procedure, reason: RIGHT_OFF_REASON, right: door },
      };
};

/**
 * Remote guard: a call from a non-loopback `Host` meets the door of its procedure (`remoteDoorOf`): a procedure that
 * only the PC may call (`PC_ONLY_PROCEDURES`, a `settings.set` of the network, the password, the rights or a path, a
 * `projects.add` with an `outputRoot`) answers `FORBIDDEN` always, one under a right (`RIGHT_PROCEDURES`, and any change or delete
 * open to every device: `generate`) answers `FORBIDDEN` with reason `right-off` while `rights()` says that right is off. `rights` is
 * read at each call, so a switch acts at once. The refusal is logged with the Tailscale user. The purge of the active session's own
 * frames passes (`isSessionPurge`; it needs `scope`). Runs as an oRPC client interceptor; `context` is the `RpcCaller` the
 * HTTP layer passed to `handle`. A caller on this PC meets no door.
 */
export const remoteGuard =
  (
    log: Logger,
    rights: () => RemoteRights = () => DEFAULT_REMOTE_RIGHTS,
    scope?: Pick<AnonymousScope, 'hidden'>,
  ) =>
  async <T>(options: {
    path: readonly string[];
    context: unknown;
    input?: unknown;
    next: () => Promise<T>;
  }): Promise<T> => {
    const procedure = options.path.join('.');
    const { remote, user } = callerIn(options.context);
    const refusal =
      remote && !isSessionPurge(procedure, options.input, scope)
        ? refusalOf(procedure, remoteDoorOf(procedure, options.input), rights())
        : undefined;
    if (refusal !== undefined) {
      log.warn({ procedure, user }, `refused: ${refusal.reason}`);
      throw new AppError('FORBIDDEN', refusal.message, { details: refusal.details });
    }
    return options.next();
  };
