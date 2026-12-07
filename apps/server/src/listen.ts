import {
  AppError,
  isLlmPort,
  LLM_PORT_MESSAGE,
  RESERVED_PORT_MESSAGE,
  PRODUCT_NAME,
} from '@onart/contracts';

import { isFreeToUse } from './config.ts';

import { createServer } from 'node:net';
import { Server as TlsServer, createServer as createTlsServer } from 'node:tls';

import type { Logger } from 'pino';
import type { Server, Socket } from 'node:net';

/** The address of this PC only: the studio always listens on it, whatever `network.lan` says. */
export const LOOPBACK = '127.0.0.1';

/** Every IPv4 interface: what the network listener binds while `network.lan` is on, for the phone. */
const ALL_IPV4 = '0.0.0.0';

const listenError = (error: NodeJS.ErrnoException, host: string, port: number): AppError => {
  const where = `${host}:${String(port)}`;
  if (error.code === 'EADDRINUSE') {
    return new AppError(
      'CONFLICT',
      `Port ${where} is busy: another ${PRODUCT_NAME} server or another program holds it. Stop it, or set network.port in the settings (ports.server in config.json)`,
      { details: { port }, cause: error },
    );
  }
  if (error.code === 'EACCES') {
    return new AppError(
      'CONFLICT',
      `Windows refuses port ${where}; it may sit in a range Hyper-V reserved (netsh interface ipv4 show excludedportrange protocol=tcp). Set network.port in the settings (ports.server in config.json)`,
      { details: { port }, cause: error },
    );
  }
  return new AppError('INTERNAL', `Cannot listen on ${where}: ${error.message}`, { cause: error });
};

/**
 * Binds `server` to `host`:`port` (loopback by default) and resolves
 * with the port it got (0 picks a free one). A busy port rejects with a clear `CONFLICT`, so a
 * second studio never starts silently.
 */
export const listen = (server: Server, port: number, host: string = LOOPBACK): Promise<number> =>
  new Promise((resolve, reject) => {
    if (!isFreeToUse(port)) {
      reject(
        new AppError(
          'INVALID_INPUT',
          `Port ${String(port)}: ${isLlmPort(port) ? LLM_PORT_MESSAGE : RESERVED_PORT_MESSAGE}`,
        ),
      );
      return;
    }
    const onError = (error: NodeJS.ErrnoException): void => {
      server.off('listening', onListening);
      reject(listenError(error, host, port));
    };
    const onListening = (): void => {
      server.off('error', onError);
      const address = server.address();
      resolve(typeof address === 'object' && address !== null ? address.port : port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen({ port, host, exclusive: true });
  });

/**
 * Moves the loopback listener of `server` from `from` to `to`, live: `to` is tried first, so a port something holds is refused
 * (`CONFLICT`) with the listener where it was. The connections that are open (the answer to the call that moves it, an event
 * stream) stay on the old port until they end; only new ones go to `to`. When the listener cannot go back to `from` either
 * (something took the port in between), that is logged and the call still rejects with the error of the move.
 */
export const moveListener = async (
  server: Server,
  from: number,
  to: number,
  log: Logger,
): Promise<number> => {
  const trial = createServer();
  await listen(trial, to);
  await new Promise<void>((resolve) => {
    trial.close(() => {
      resolve();
    });
  });
  server.close();
  try {
    return await listen(server, to);
  } catch (error) {
    // the port was taken in the instant between the trial and now: the listener goes back to where it was
    await listen(server, from).catch((back: unknown) => {
      log.error({ err: back, port: from }, 'the loopback listener could not go back to its port');
    });
    throw error;
  }
};

/** The network listener: the studio's second door, open only while phone access is on (`network.lan`). */
export interface LanListener {
  /** Whether the door is open now (what `networkInForce.lan` reports). */
  readonly on: () => boolean;
  /**
   * Opens the door (binds every IPv4 interface on the studio's port) or closes it: no new connection is accepted and every
   * connection that came in by it ends at once, an open event stream among them. The loopback listener is never touched.
   * The caller runs one call at a time (`lan-control.ts`). A bind that fails rejects, and the door stays shut.
   */
  readonly set: (on: boolean) => Promise<void>;
}

/** What {@link makeLanListener} needs. */
export interface LanListenerOptions {
  /** The studio's HTTP server: a connection the network listener accepts is handed to it like any other. */
  readonly http: Server;
  /** The port to bind: the one the loopback listener got. */
  readonly port: () => number;
  /** The interface to bind: every IPv4 one; a test names a loopback address it may bind without a firewall prompt. */
  readonly host?: string | undefined;
  readonly log: Logger;
  /**
   * The certificate to present, asked each time the listener opens: a door that has it speaks TLS (the https door)
   * and hands the decrypted connection to `http`; with none it is the plain door.
   */
  readonly secure?: (() => Promise<{ readonly key: string; readonly cert: string }>) | undefined;
}

/** A network listener that also says the port it holds. */
export interface PortedListener extends LanListener {
  /** The port the door holds now (the real one when 0 was asked), or `undefined` while it is shut. */
  readonly port: () => number | undefined;
  /**
   * Asks for the certificate again and presents a new one from the next handshake on (an address the PC gained or lost); nothing
   * for a door that speaks plain http, or one that is shut. Rejects when the certificate cannot be made; the door keeps the one it has.
   */
  readonly refresh: () => Promise<void>;
}

/**
 * Builds the network listener. Windows routes a connection to 127.0.0.1 to the loopback listener when both hold the
 * port, so a socket this one accepts is never the PC's own: closing it cuts exactly the devices that are not the PC, judged by
 * the interface the socket arrived on (its peer), never by a `Host`.
 */
export const makeLanListener = ({
  http,
  port,
  host = ALL_IPV4,
  log,
  secure,
}: LanListenerOptions): PortedListener => {
  const sockets = new Set<Socket>();
  let door: Server | undefined;
  let bound: number | undefined;
  // the certificate the TLS door presents now
  let presented: string | undefined;

  /** Presents the certificate `secure` gives now, when it is not the one on the door (cheap while nothing is due). */
  const renew = async (server: Server): Promise<void> => {
    if (secure === undefined) {
      return;
    }
    const next = await secure();
    if (door === server && next.cert !== presented && server instanceof TlsServer) {
      server.setSecureContext(next);
      presented = next.cert;
      log.info('https certificate renewed');
    }
  };

  /** The same at each connection, so an address the PC gained while the door stays open is named from the next one; a failure is only logged. */
  const renewOnConnection = (server: Server): void => {
    renew(server).catch((error: unknown) => {
      log.error({ err: error }, 'https certificate renewal failed');
    });
  };

  const open = async (): Promise<void> => {
    if (door !== undefined) {
      return;
    }
    const handOver = (socket: Socket): void => {
      http.emit('connection', socket);
    };
    const first = await secure?.();
    const next = first === undefined ? createServer(handOver) : createTlsServer(first, handOver);
    presented = first?.cert;
    // the raw socket is tracked at once, so a handshake still running is cut by a close too
    next.on('connection', (socket: Socket) => {
      sockets.add(socket);
      socket.once('close', () => sockets.delete(socket));
      renewOnConnection(next);
    });
    bound = await listen(next, port(), host);
    door = next;
    log.info({ host, port: bound, tls: secure !== undefined }, 'network listener open');
  };

  const close = async (): Promise<void> => {
    const closing = door;
    door = undefined;
    bound = undefined;
    if (closing === undefined) {
      return;
    }
    const closed = new Promise<void>((resolve) => {
      closing.close(() => {
        resolve();
      });
    });
    for (const socket of sockets) {
      socket.destroy();
    }
    await closed;
    log.info('network listener closed');
  };

  return {
    on: () => door !== undefined,
    port: () => bound,
    refresh: async () => {
      if (door !== undefined) {
        await renew(door);
      }
    },
    set: (on) => (on ? open() : close()),
  };
};
