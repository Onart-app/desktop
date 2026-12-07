import { engineUnreachable } from './comfy-errors.ts';
import { engineAuthHeaders } from './engine-secret.ts';

/** An HTTP answer from the engine: the status and the parsed JSON body (text when not JSON). */
export interface ComfyAnswer {
  readonly status: number;
  readonly body: unknown;
}

/** An HTTP answer carrying raw bytes (a picture). */
export interface ComfyBytes {
  readonly status: number;
  readonly bytes: Uint8Array;
}

const TIMEOUT_MS = 30_000;

const parse = (text: string): unknown => {
  if (text === '') {
    return undefined;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
};

const readAnswer = async (response: Response): Promise<ComfyAnswer> => ({
  status: response.status,
  body: parse(await response.text()),
});

/** A request's body and its content type; none for a bare call. */
interface Payload {
  readonly body: string | Uint8Array;
  readonly type: string;
}

/**
 * One call to the engine on 127.0.0.1 with its secret (`engine-secret.ts`), its answer read by `read`. A refused connection, a timeout or a broken answer is
 * `ENGINE_UNAVAILABLE`; any HTTP status comes back for the caller to judge.
 */
const callEngine = async <T>(
  port: number,
  {
    method,
    path,
    timeoutMs = TIMEOUT_MS,
  }: { method: 'GET' | 'POST'; path: string; timeoutMs?: number },
  payload: Payload | undefined,
  read: (response: Response) => Promise<T>,
): Promise<T> => {
  try {
    const response = await fetch(`http://127.0.0.1:${String(port)}${path}`, {
      method,
      ...(payload === undefined ? {} : { body: payload.body }),
      headers: {
        ...(payload === undefined ? {} : { 'content-type': payload.type }),
        ...engineAuthHeaders(port),
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    return await read(response);
  } catch (error) {
    throw engineUnreachable(`${method} ${path} failed`, error);
  }
};

/**
 * One call to the engine's HTTP API on 127.0.0.1 with a JSON body. A refused connection or a timeout is
 * `ENGINE_UNAVAILABLE`; any HTTP status comes back for the caller to judge.
 */
export const comfyCall = async (
  port: number,
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
): Promise<ComfyAnswer> =>
  callEngine(
    port,
    { method, path },
    body === undefined ? undefined : { body: JSON.stringify(body), type: 'application/json' },
    readAnswer,
  );

/** One `GET` to the engine given up after `timeoutMs` instead of the usual 30 s; failures are as in {@link comfyCall}. */
export const comfyGetWithin = async (
  port: number,
  path: string,
  timeoutMs: number,
): Promise<ComfyAnswer> =>
  callEngine(port, { method: 'GET', path, timeoutMs }, undefined, readAnswer);

/**
 * One `POST` to the engine with a raw body and a raw answer: the pictures of the session's memory routes
 * (`onart_ops/session.py`). Failures are as in {@link comfyCall}.
 */
export const comfyPostBytes = async (
  port: number,
  path: string,
  body?: Uint8Array,
): Promise<ComfyBytes> =>
  callEngine(
    port,
    { method: 'POST', path },
    body === undefined ? undefined : { body, type: 'application/octet-stream' },
    async (response) => ({
      status: response.status,
      bytes: new Uint8Array(await response.arrayBuffer()),
    }),
  );
