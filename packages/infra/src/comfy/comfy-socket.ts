import { randomUUID } from 'node:crypto';

import { engineUnreachable } from './comfy-errors.ts';
import { parseComfyMessage } from './comfy-messages.ts';
import { FEATURE_FLAGS_MESSAGE, parsePreviewFrame } from './comfy-previews.ts';
import { engineAuthHeaders } from './engine-secret.ts';

import type { ComfyMessage } from './comfy-messages.ts';
import type { PromptPreview } from './comfy-previews.ts';
import type { AppError } from '@onart/contracts';
import type { EnginePreview } from '@onart/core';

/** Who listens for the messages of one prompt. */
interface PromptListener {
  /** A message that names this prompt. */
  onMessage(message: ComfyMessage): void;
  /** A live preview of the step this prompt is on; the hub routes it by the `prompt_id` in its metadata. */
  onPreview?(preview: EnginePreview): void;
  /** The socket ended while the prompt was subscribed: its messages are lost. */
  onDrop(error: AppError): void;
}

/** An open connection's identity: the id every prompt posted on it must carry. */
interface ComfyConnection {
  readonly clientId: string;
}

/**
 * The engine's one `/ws` connection, shared by all jobs (ComfyUI v0.40 keeps one socket per
 * client id and pops it by id when any socket of that id closes, so a socket per job would
 * race). Messages are routed to the listener of their `prompt_id`; so are the binary preview
 * frames (type 4, with the prompt in their metadata), which ComfyUI sends because the first thing
 * this hub says on a new socket is `feature_flags { supports_preview_metadata: true }`. Any other binary
 * frame is dropped.
 */
export interface ComfyHub {
  /**
   * The open connection to the engine on `port`: the existing one, or a new one (the first
   * run, after a drop, after the port changed). `ENGINE_UNAVAILABLE` when it does not open.
   */
  open(port: number): Promise<ComfyConnection>;
  /** Routes the messages of `promptId` to `listener` until the returned function is called. */
  subscribe(promptId: string, listener: PromptListener): () => void;
  /** Closes the connection and resolves when it is closed; later `open` calls reconnect. */
  close(): Promise<void>;
}

/** Options of `makeComfyHub`. */
export interface ComfyHubOptions {
  /** The id of the first connection (default: random); reconnects get a fresh one. */
  readonly clientId?: string;
}

const OPEN_TIMEOUT_MS = 10_000;
const CLOSE_TIMEOUT_MS = 3000;

interface Live {
  readonly port: number;
  readonly clientId: string;
  readonly socket: WebSocket;
  /** Settles when the socket is open (rejects when it never opens). */
  readonly ready: Promise<void>;
  /** Settles when the socket has closed, whoever closed it. */
  readonly closed: Promise<void>;
}

const newClientId = (): string => randomUUID().replaceAll('-', '');

/** Opens `ws://127.0.0.1:<port>/ws?clientId=<id>` with Node's own WebSocket, carrying the engine's secret in its handshake. */
const connect = (
  port: number,
  clientId: string,
  on: { text: (text: string) => void; binary: (data: ArrayBuffer) => void },
  onEnd: () => void,
): Live => {
  const socket = new WebSocket(
    `ws://127.0.0.1:${String(port)}/ws?clientId=${encodeURIComponent(clientId)}`,
    { headers: engineAuthHeaders(port) },
  );
  socket.binaryType = 'arraybuffer';
  let open = false;
  let timer: NodeJS.Timeout | undefined;
  let closedNow: () => void = () => undefined;
  const closed = new Promise<void>((done) => {
    closedNow = done;
  });
  const ready = new Promise<void>((resolve, reject) => {
    timer = setTimeout(() => {
      reject(engineUnreachable('its WebSocket did not open'));
      socket.close();
    }, OPEN_TIMEOUT_MS);
    socket.addEventListener('open', () => {
      open = true;
      clearTimeout(timer);
      socket.send(FEATURE_FLAGS_MESSAGE); // first, before anything else, so previews carry their prompt id
      resolve();
    });
    socket.addEventListener('close', () => {
      clearTimeout(timer);
      if (!open) {
        reject(engineUnreachable('its WebSocket closed before it opened'));
      }
    });
  });
  // The caller may not be awaiting yet when a drop rejects it: not an unhandled rejection.
  void ready.catch(() => undefined);
  socket.addEventListener('message', (event: MessageEvent) => {
    if (typeof event.data === 'string') {
      on.text(event.data);
    } else if (event.data instanceof ArrayBuffer) {
      on.binary(event.data);
    }
  });
  socket.addEventListener('close', () => {
    closedNow();
    onEnd();
  });
  return { port, clientId, socket, ready, closed };
};

/**
 * The shared `/ws` connection of one ComfyUI engine process.
 * Reconnects lazily: a dropped socket fails the prompts subscribed to it
 * (`ENGINE_UNAVAILABLE`, their messages are gone) and the next `open` connects again under a
 * new client id, so a late close of the old socket cannot unregister the new one on the
 * server.
 */
export const makeComfyHub = (options: ComfyHubOptions = {}): ComfyHub => {
  const listeners = new Map<string, PromptListener>();
  let current: Live | undefined;
  let nextClientId = options.clientId ?? newClientId();

  const failAll = (reason: string): void => {
    const error = engineUnreachable(reason);
    const dropped = [...listeners.values()];
    listeners.clear();
    for (const listener of dropped) {
      listener.onDrop(error);
    }
  };

  const route = (text: string): void => {
    const message = parseComfyMessage(text);
    if (message !== undefined) {
      listeners.get(message.data.prompt_id)?.onMessage(message);
    }
  };

  const routePreview = (data: ArrayBuffer): void => {
    const found: PromptPreview | undefined = parsePreviewFrame(data);
    if (found !== undefined) {
      listeners.get(found.promptId)?.onPreview?.(found.preview);
    }
  };

  const retire = async (live: Live): Promise<void> => {
    if (current === live) {
      current = undefined;
    }
    live.socket.close();
    await Promise.race([live.closed, new Promise((done) => setTimeout(done, CLOSE_TIMEOUT_MS))]);
  };

  const start = (port: number): Live => {
    const clientId = nextClientId;
    nextClientId = newClientId();
    const live: Live = connect(port, clientId, { text: route, binary: routePreview }, () => {
      if (current === live) {
        current = undefined;
        failAll('its WebSocket closed during the job');
      }
    });
    current = live;
    return live;
  };

  return {
    open: async (port) => {
      if (current !== undefined && current.port !== port) {
        await retire(current);
        failAll('the engine moved to another port');
      }
      const live = current ?? start(port);
      try {
        await live.ready;
      } catch (error) {
        await retire(live);
        throw error;
      }
      return { clientId: live.clientId };
    },
    subscribe: (promptId, listener) => {
      listeners.set(promptId, listener);
      return () => {
        if (listeners.get(promptId) === listener) {
          listeners.delete(promptId);
        }
      };
    },
    close: async () => {
      const live = current;
      current = undefined;
      if (live !== undefined) {
        live.socket.close();
        await Promise.race([
          live.closed,
          new Promise((done) => setTimeout(done, CLOSE_TIMEOUT_MS)),
        ]);
      }
      failAll('the engine connection was closed');
    },
  };
};
