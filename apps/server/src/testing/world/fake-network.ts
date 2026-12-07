/**
 * The world's network: a fake model host on a free loopback port and the two `fetch`es the studio gets (the hub
 * client's and the downloader's). The studio never reaches the real network from a world: every address that is not the
 * fake Hugging Face, the model host or a known GitHub release is refused.
 */
import { createServer } from 'node:http';

import type { GpuCard, HardwareFacts, InstallFailureKind } from '@onart/contracts';
import type { StubFailure } from '@onart/infra';
import type {
  FakeFalBehavior,
  FakeOpenAiImagesBehavior,
  FakeReleaseMode,
} from '@onart/infra/testing';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { FakeHf } from '../fake-hf.ts';
import type { Blob } from './model-files.ts';

/** How the fake Hugging Face behaves now. */
export type HubMode = 'ok' | 'offline' | 'rate-limited';

/** How the stub engine's parts behave: read at every load, so a preset changes them while the world runs. */
export interface StubMemorySwitches {
  /** The stub plays a model that runs on the GPU: its parts load to VRAM and a job passes the room gate (default: a CPU model). */
  onGpu: boolean;
  /** Parts start out of memory: a job whose part is not held is refused `not-loaded` until it is loaded. Read when a part is first seen. */
  startAbsent: boolean;
  /** How long each part load takes (ms). */
  loadMs: number;
  /** The next loads fail with an out-of-memory error. */
  failLoad: boolean;
  /** The next load crashes the engine: every part leaves memory (cause `engine-exit`). */
  crashLoad: boolean;
}

/** The other programs on the GPU (the memory scene's fake nvidia-smi): what they use of it, and their names. */
export interface GpuOthers {
  /** Used by the desktop and other programs, in MB; ours (the stub's parts, the LLM server) comes on top. */
  usedMb: number;
  /** The programs nvidia-smi names. */
  foreign: { pid: number; name: string }[];
}

/** What the world switches while it runs. */
export interface Switches {
  /**
   * Every stub job fails while it runs with `ENGINE_FAILED` of this kind before sampler step `atStep`; undefined = they
   * run through (the `jobs/fail-running` preset). `unavailable` is played before a job starts: no preset asks for it.
   */
  jobFailure: Exclude<StubFailure, { kind: 'unavailable' }> | undefined;
  /** The fake Hugging Face: normal, unreachable (a network error) or answering 429 to every `/api/` call. */
  hubMode: HubMode;
  /** The `Retry-After` of the 429, in seconds. */
  retryAfterSec: number;
  /** `<repo>/<path>` of LoRA files whose body is sent to {@link HOLD_FRACTION} and then held open. */
  heldLoras: Set<string>;
  /** File names (model host) held open at {@link HOLD_FRACTION}. */
  heldModels: Set<string>;
  /** The model host answers every request with this status while set. */
  modelStatus: number | undefined;
  /** The stub engine's pause per phase and step; read at the start of each job. */
  stubStepMs: number;
  /** The total memory of the GPU the world reports (MB); undefined = no GPU reading, every fit reads «unknown». */
  gpuTotalMb: number | undefined;
  /** Every card the world's nvidia-smi lists, the first being the one `gpuTotalMb` is about (a `hardware/*` preset sets it); undefined = the reading lists none. */
  gpuCards: GpuCard[] | undefined;
  /** The PC the world's hardware probe reports (a `hardware/*` preset sets it); undefined = the read learns nothing, as for a studio with no probe. */
  hardware: HardwareFacts | undefined;
  /** The PC's total RAM the world reports (MB); undefined = the real machine's, which no scene relies on. The «Дифузія» scene sets 64 GB. */
  ramTotalMb: number | undefined;
  /** The stub engine's parts: out of memory at start, slow, failing (the `memory` scene sets them). */
  stubMemory: StubMemorySwitches;
  /** nvidia-smi fails (the memory reading reads «дані застаріли»); the `memory` scene's `memory/probe-stale` sets it. */
  gpuFails: boolean;
  /** Other programs on the GPU; undefined = the legacy reading (2000 MB used, nobody named). The `memory` scene sets it. */
  gpuOthers: GpuOthers | undefined;
  /** What the next engine install does at its packages step, once: wait until cancelled (`hold`), fail, or run through (`ok`). */
  installNext: 'ok' | 'hold' | 'fail';
  /** The typed cause of the install that fails at its packages step (`installNext: 'fail'`). */
  installFailure: InstallFailureKind;
  /** What the download of llama.cpp's pinned zips does (`llama/*` presets): serve them, hold half-way until cancelled, serve other bytes, or fail to connect. */
  llamaDownload: FakeReleaseMode;
  /** The fake ComfyUI is out of use as if it were not installed: every generating door refuses at once (`engine/missing`). */
  engineMissing: boolean;
  /** How the fake fal answers the next submit (`cloud/*` presets): it draws, fails as a provider fails, or holds the request. */
  falBehavior: FakeFalBehavior;
  /** How the fake service on the OpenAI images wire answers the next call that draws (`cloud/images-*` presets). */
  imagesBehavior: FakeOpenAiImagesBehavior;
  /** Whether the fake service on the OpenAI images wire lists its models (`cloud/compatible*` presets); false answers 404 to `GET /models`. */
  imagesListed: boolean;
}

/** A held download stops here: about 40 % of the body. */
const HOLD_FRACTION = 0.4;

/** The switches at a world's start. */
export const initialSwitches = (stubStepMs: number): Switches => ({
  jobFailure: undefined,
  hubMode: 'ok',
  retryAfterSec: 20,
  heldLoras: new Set(),
  heldModels: new Set(),
  modelStatus: undefined,
  stubStepMs,
  gpuTotalMb: undefined,
  gpuCards: undefined,
  hardware: undefined,
  ramTotalMb: undefined,
  stubMemory: { onGpu: false, startAbsent: false, loadMs: 0, failLoad: false, crashLoad: false },
  gpuFails: false,
  gpuOthers: undefined,
  installNext: 'ok',
  installFailure: 'other',
  llamaDownload: 'ok',
  engineMissing: false,
  falBehavior: { kind: 'ok' },
  imagesBehavior: { kind: 'ok' },
  imagesListed: true,
});

/** Sends `limit` bytes of `body` and then nothing, until the client leaves. */
const holdOpen = (response: ServerResponse, body: Buffer): void => {
  const limit = Math.floor(body.length * HOLD_FRACTION);
  response.writeHead(200, { 'content-length': body.length });
  for (let at = 0; at < limit; at += 16_384) {
    response.write(body.subarray(at, Math.min(limit, at + 16_384)));
  }
};

/** Answers a model host request for `blob`: whole, from a `Range`, or held at 40 %. */
const serveBlob = (
  request: IncomingMessage,
  response: ServerResponse,
  blob: Blob,
  held: boolean,
): void => {
  if (held) {
    holdOpen(response, blob.content);
    return;
  }
  const start = /^bytes=(\d+)-$/.exec(request.headers.range ?? '')?.[1];
  if (start === undefined) {
    response.writeHead(200, { 'content-length': blob.content.length });
    response.end(blob.content);
    return;
  }
  const from = Number(start);
  const total = blob.content.length;
  response.writeHead(206, {
    'content-length': total - from,
    'content-range': `bytes ${String(from)}-${String(total - 1)}/${String(total)}`,
  });
  response.end(blob.content.subarray(from));
};

/** The fake model host: `GET /<file name>` serves a blob, whole, from a Range, or held at 40 %. */
export const startModelHost = async (
  blobs: ReadonlyMap<string, Blob>,
  switches: Switches,
): Promise<{ server: Server; port: number }> => {
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    const name = decodeURIComponent((request.url ?? '').replace(/^\//, '').split('?')[0] ?? '');
    const blob = blobs.get(name);
    if (switches.modelStatus !== undefined || blob === undefined) {
      response.writeHead(switches.modelStatus ?? 404).end();
    } else {
      serveBlob(request, response, blob, switches.heldModels.has(name));
    }
  });
  await new Promise<void>((done) => {
    server.listen(0, '127.0.0.1', done);
  });
  return { server, port: (server.address() as AddressInfo).port };
};

const hrefOf = (input: Parameters<typeof fetch>[0]): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

/** The abort signal of a `fetch` call, whichever way it was given. */
const signalOf = (input: Parameters<typeof fetch>[0], init: RequestInit | undefined) =>
  init?.signal ?? (input instanceof Request ? input.signal : undefined);

/** A 200 whose body is the first 40 % of `bytes` and then silence; an abort errors the stream. */
const heldResponse = (bytes: Buffer, signal: AbortSignal | null | undefined): Response => {
  const limit = Math.floor(bytes.length * HOLD_FRACTION);
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let at = 0; at < limit; at += 16_384) {
        controller.enqueue(new Uint8Array(bytes.subarray(at, Math.min(limit, at + 16_384))));
      }
      signal?.addEventListener('abort', () => {
        controller.error(signal.reason);
      });
    },
  });
  return new Response(body, { status: 200, headers: { 'content-length': String(bytes.length) } });
};

/** `https://huggingface.co/<owner>/<repo>/resolve/<rev>/<path>` → the repo id and the path, else undefined. */
const resolveOf = (href: string): { repo: string; path: string } | undefined => {
  const match = /^https:\/\/huggingface\.co\/([^/]+\/[^/]+)\/resolve\/[^/]+\/(.+?)(?:\?.*)?$/.exec(
    href,
  );
  return match === null
    ? undefined
    : { repo: match[1] ?? '', path: decodeURIComponent(match[2] ?? '') };
};

/** The 429 the rate-limited mode answers to an `/api/` call. */
const rateLimited = (retryAfterSec: number): Response =>
  new Response(JSON.stringify({ error: 'Too many requests' }), {
    status: 429,
    headers: { 'content-type': 'application/json', 'retry-after': String(retryAfterSec) },
  });

/** The files of the fake Hugging Face's repos: repo → path → bytes. */
export type RepoFiles = ReadonlyMap<string, Readonly<Record<string, Buffer>>>;

/** The bytes of a held LoRA file this request would read from the start, else undefined. */
const heldBytes = (
  input: Parameters<typeof fetch>[0],
  init: RequestInit | undefined,
  switches: Switches,
  repoFiles: RepoFiles,
): Buffer | undefined => {
  const target = resolveOf(hrefOf(input));
  const range = new Headers(init?.headers ?? (input instanceof Request ? input.headers : {})).get(
    'range',
  );
  const openRange = range === null || /^bytes=\d+-$/.test(range);
  if (
    target === undefined ||
    !openRange ||
    !switches.heldLoras.has(`${target.repo}/${target.path}`)
  ) {
    return undefined;
  }
  return repoFiles.get(target.repo)?.[target.path];
};

/** The `fetch` of the hub client: the fake Hugging Face behind the switches (offline, 429, a held LoRA body). */
const makeHubFetch =
  (hf: FakeHf, switches: Switches, repoFiles: RepoFiles): typeof fetch =>
  (input, init) => {
    if (switches.hubMode === 'offline') {
      return Promise.reject(new TypeError('fetch failed'));
    }
    if (
      switches.hubMode === 'rate-limited' &&
      hrefOf(input).startsWith('https://huggingface.co/api/')
    ) {
      return Promise.resolve(rateLimited(switches.retryAfterSec));
    }
    const bytes = heldBytes(input, init, switches, repoFiles);
    return bytes === undefined
      ? hf.fetch(input, init)
      : Promise.resolve(heldResponse(bytes, signalOf(input, init)));
  };

/**
 * The `fetch`es of the studio: the hub client's, and the downloader's (model files and LoRA files share one). The
 * downloader's refuses every address except a LoRA repo of the fake, Hugging Face and GitHub model URLs (served by the
 * model host under their last path segment).
 */
export const makeFetches = (
  hf: FakeHf,
  switches: Switches,
  repoFiles: RepoFiles,
  hostPort: () => number,
): { hubFetch: typeof fetch; downloadFetch: typeof fetch } => {
  const hubFetch = makeHubFetch(hf, switches, repoFiles);
  const downloadFetch: typeof fetch = (input, init) => {
    const href = hrefOf(input);
    const target = resolveOf(href);
    if (target !== undefined && repoFiles.has(target.repo)) {
      return hubFetch(input, init);
    }
    if (!/^https:\/\/(huggingface\.co|github\.com)\//.test(href)) {
      return Promise.reject(new TypeError(`The world does not serve ${href}`));
    }
    const name = href.slice(href.lastIndexOf('/') + 1).split('?')[0] ?? '';
    return fetch(`http://127.0.0.1:${String(hostPort())}/${name}`, init);
  };
  return { hubFetch, downloadFetch };
};
