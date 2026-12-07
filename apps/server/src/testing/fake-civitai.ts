/**
 * A fake Civitai on a free port: the endpoints the studio's Civitai client and download use — the list (`GET /api/v1/models`: `types`, repeated
 * `baseModels`, `query`, `cursor` paging, most downloaded first), one model (`GET /api/v1/models/<id>`, a 404 for an unknown one as Civitai answers a
 * gone or archived model), the download (`GET /api/download/models/<version id>`: a 401 without the fake's `key` as a bearer, else a 307 to a
 * CDN address on ANOTHER host name, so a key that followed the redirect would show) and the pictures of its image host. Models and bytes are
 * the test's; nothing here reaches the real network, and a test's `fetch` (`civitai.fetch`) rewrites `https://civitai.com` and
 * `https://image.civitai.com` to this host.
 */
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';

import {
  closeLocal,
  listenLocal,
  rangeOf,
  rewritingFetch,
  sendBytes,
  sendJson,
} from './fake-hf.ts';

import type { CdnEntry } from './fake-hf.ts';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';

/** One file of a fake version. */
export interface FakeCivitaiFile {
  readonly name: string;
  readonly bytes: Buffer;
  /** Civitai's `primary` flag; true unless said otherwise. */
  readonly primary?: boolean;
  /** Civitai's file `type`; `Model`. */
  readonly type?: string;
}

/** One picture of a fake version: its bytes, Civitai's browsing level of it and the prompt that made it. */
export interface FakeCivitaiPicture {
  readonly bytes: Buffer;
  readonly nsfwLevel?: number;
  readonly prompt?: string;
}

/** One model of the fake with its one version. */
export interface FakeCivitaiModel {
  readonly id: number;
  readonly name: string;
  /** The version's `baseModel` (`SDXL 1.0`). */
  readonly base: string;
  /** The version's id; the model's id times ten. */
  readonly versionId?: number;
  readonly creator?: string;
  readonly description?: string;
  readonly nsfw?: boolean;
  readonly downloads?: number;
  readonly likes?: number;
  readonly trainedWords?: readonly string[];
  /** `allowCommercialUse`; `Image`, `Rent`. */
  readonly commercial?: readonly string[];
  /** The version is in early access: its `availability` is not `Public`. */
  readonly earlyAccess?: boolean;
  /** The version's files; one `.safetensors` of a few bytes when absent. */
  readonly files?: readonly FakeCivitaiFile[];
  readonly pictures?: readonly FakeCivitaiPicture[];
}

/** What the test sets up. */
export interface FakeCivitaiOptions {
  readonly models: readonly FakeCivitaiModel[];
  /** Models per list page (the cursor paging); 100 like Civitai. */
  readonly pageSize?: number;
  /** The key a download takes as `Authorization: Bearer <key>`; none accepts no key. */
  readonly key?: string;
}

/** A running fake and its switches. */
export interface FakeCivitai {
  readonly baseUrl: string;
  /** `fetch` with `https://civitai.com` and `https://image.civitai.com` rewritten to this host: the studio's Civitai client, picture fetch and downloader use it. */
  readonly fetch: typeof fetch;
  /** Every request so far as `METHOD path?query`, in order. */
  readonly seen: string[];
  /** The requests that carried an `Authorization` header, as `METHOD path`, in order: where the key went. */
  readonly authed: string[];
  /** The key a download (and a bearer on any call) takes; set it to revoke a stored one. */
  key: string | undefined;
  /** The SHA256 of a file's bytes, upper case as Civitai writes it. */
  sha256Of(modelId: number, name: string): string;
  /** Stops the server; the next connection is refused. */
  stop(): Promise<void>;
}

const sha256 = (bytes: Buffer): string =>
  createHash('sha256').update(bytes).digest('hex').toUpperCase();
const versionOf = (model: FakeCivitaiModel): number => model.versionId ?? model.id * 10;
const filesOf = (model: FakeCivitaiModel): readonly FakeCivitaiFile[] =>
  model.files ?? [
    { name: `model_${String(model.id)}.safetensors`, bytes: Buffer.from(`m${String(model.id)}`) },
  ];
const pictureType = (bytes: Buffer): string => (bytes[0] === 0xff ? 'jpeg' : 'png');
const IMAGE_HOST = 'https://image.civitai.com';
/** The addresses the fake stands in for: Civitai's API and its image host. */
const CIVITAI_HOSTS = /^https:\/\/(?:image\.)?civitai\.com(?=[/?#]|$)/;
/** The host name the CDN answer sends a download to: not the API's, so a key that followed the redirect would be seen. */
const CDN_HOST = 'localhost';

/** One file as Civitai's API lists it. */
const apiFile = (file: FakeCivitaiFile, versionId: number): Record<string, unknown> => ({
  id: versionId,
  name: file.name,
  sizeKB: file.bytes.length / 1024,
  type: file.type ?? 'Model',
  metadata: { format: 'SafeTensor' },
  hashes: { SHA256: sha256(file.bytes), AutoV2: sha256(file.bytes).slice(0, 10) },
  downloadUrl: `https://civitai.com/api/download/models/${String(versionId)}`,
  ...(file.primary === false ? {} : { primary: true }),
});

/** The object `GET /api/v1/models` and `/api/v1/models/<id>` answer with. */
const apiModel = (model: FakeCivitaiModel): Record<string, unknown> => {
  const versionId = versionOf(model);
  return {
    id: model.id,
    name: model.name,
    ...(model.description === undefined ? {} : { description: model.description }),
    type: 'LORA',
    nsfw: model.nsfw ?? false,
    allowCommercialUse: model.commercial ?? ['Image'],
    availability: 'Public',
    stats: { downloadCount: model.downloads ?? 1, thumbsUpCount: model.likes ?? 1 },
    creator: { username: model.creator ?? 'maker', image: null },
    modelVersions: [
      {
        id: versionId,
        baseModel: model.base,
        publishedAt: '2026-03-01T00:00:00.000Z',
        availability: model.earlyAccess === true ? 'EarlyAccess' : 'Public',
        ...((model.trainedWords?.length ?? 0) > 0 ? { trainedWords: model.trainedWords } : {}),
        files: filesOf(model).map((file) => apiFile(file, versionId)),
        images: (model.pictures ?? []).map((picture, at) => ({
          url: `${IMAGE_HOST}/fake/${String(model.id)}/${String(at)}.${pictureType(picture.bytes)}`,
          type: 'image',
          nsfwLevel: picture.nsfwLevel ?? 1,
          ...(picture.prompt === undefined ? {} : { meta: { prompt: picture.prompt } }),
        })),
        downloadUrl: `https://civitai.com/api/download/models/${String(versionId)}`,
      },
    ],
  };
};

/** The fake as a server object. */
class FakeCivitaiServer implements FakeCivitai {
  baseUrl = '';
  readonly seen: string[] = [];
  readonly authed: string[] = [];
  key: string | undefined;

  private readonly byId: Map<number, FakeCivitaiModel>;
  private readonly cdn = new Map<string, CdnEntry>();
  /** The listening server: {@link startFakeCivitai} binds it. */
  readonly server: Server;
  private counter = 0;
  private readonly options: FakeCivitaiOptions;

  constructor(options: FakeCivitaiOptions) {
    this.options = options;
    this.key = options.key;
    this.byId = new Map(options.models.map((model) => [model.id, model]));
    this.server = createServer((request, response) => {
      this.handle(request, response);
    });
  }

  /** Civitai's two hosts go to the fake; any other address is refused, so a test never reaches the real network by a stray URL. */
  readonly fetch: typeof fetch = rewritingFetch(() => this.baseUrl, CIVITAI_HOSTS, 'Civitai');

  sha256Of(modelId: number, name: string): string {
    const model = this.byId.get(modelId);
    const file = model === undefined ? undefined : filesOf(model).find((one) => one.name === name);
    return sha256(file?.bytes ?? Buffer.alloc(0));
  }

  async stop(): Promise<void> {
    await closeLocal(this.server);
  }

  private handle(request: IncomingMessage, response: ServerResponse): void {
    const url = new URL(request.url ?? '/', 'http://fake');
    const line = `${request.method ?? 'GET'} ${url.pathname}`;
    this.seen.push(`${line}${url.search}`);
    if (request.headers.authorization !== undefined) {
      this.authed.push(line);
    }
    if (url.pathname.startsWith('/cdn/')) {
      this.cdnFile(url, request, response);
    } else if (url.pathname.startsWith('/fake/')) {
      this.picture(url, response);
    } else if (url.pathname.startsWith('/api/download/models/')) {
      this.download(url, request, response);
    } else if (this.refusesBearer(request)) {
      sendJson(response, 401, { error: 'Invalid token' });
    } else if (url.pathname === '/api/v1/models') {
      this.list(url, response);
    } else if (url.pathname.startsWith('/api/v1/models/')) {
      this.model(url.pathname.slice('/api/v1/models/'.length), response);
    } else {
      response.writeHead(404).end();
    }
  }

  /** A bearer the fake does not know is answered 401 on every API call, as Civitai answers a key it does not take. */
  private refusesBearer(request: IncomingMessage): boolean {
    const bearer = request.headers.authorization;
    return bearer !== undefined && bearer !== `Bearer ${this.key ?? ''}`;
  }

  private list(url: URL, response: ServerResponse): void {
    const pageSize = this.options.pageSize ?? 100;
    const bases = new Set(url.searchParams.getAll('baseModels').map((base) => base.toLowerCase()));
    const query = url.searchParams.get('query')?.toLowerCase();
    const found = [...this.byId.values()]
      .filter((model) => bases.size === 0 || bases.has(model.base.toLowerCase()))
      .filter((model) => query === undefined || model.name.toLowerCase().includes(query))
      .filter((model) => model.nsfw !== true || url.searchParams.get('nsfw') !== 'false')
      .sort((a, b) => (b.downloads ?? 1) - (a.downloads ?? 1));
    const from = Number(url.searchParams.get('cursor') ?? 0);
    const items = found.slice(from, from + pageSize).map(apiModel);
    sendJson(response, 200, {
      items,
      metadata: from + pageSize < found.length ? { nextCursor: String(from + pageSize) } : {},
    });
  }

  private model(id: string, response: ServerResponse): void {
    const model = this.byId.get(Number(id));
    if (model === undefined) {
      sendJson(response, 404, { error: `No model with id ${id}` });
    } else {
      sendJson(response, 200, apiModel(model));
    }
  }

  /** `GET /api/download/models/<version id>`: 401 without the key as a bearer, else a 307 to the CDN host. */
  private download(url: URL, request: IncomingMessage, response: ServerResponse): void {
    const versionId = Number(url.pathname.slice('/api/download/models/'.length));
    const model = [...this.byId.values()].find((one) => versionOf(one) === versionId);
    const file =
      model === undefined ? undefined : filesOf(model).find((one) => one.primary !== false);
    if (file === undefined) {
      response.writeHead(404).end();
      return;
    }
    if (this.key === undefined || request.headers.authorization !== `Bearer ${this.key}`) {
      sendJson(response, 401, { error: 'Unauthorized' });
      return;
    }
    this.counter += 1;
    const token = String(this.counter);
    this.cdn.set(token, { bytes: file.bytes, path: file.name });
    const port = new URL(this.baseUrl).port;
    response
      .writeHead(307, { location: `http://${CDN_HOST}:${port}/cdn/${token}/${file.name}` })
      .end();
  }

  private cdnFile(url: URL, request: IncomingMessage, response: ServerResponse): void {
    const entry = this.cdn.get(url.pathname.split('/')[2] ?? '');
    if (entry === undefined) {
      response.writeHead(404).end();
    } else {
      sendBytes(response, entry, rangeOf(request.headers.range));
    }
  }

  /** `GET /fake/<model id>/<n>.<ext>`: a picture of the image host. */
  private picture(url: URL, response: ServerResponse): void {
    const [, , modelId = '', file = ''] = url.pathname.split('/');
    const picture = this.byId.get(Number(modelId))?.pictures?.[Number.parseInt(file, 10)];
    if (picture === undefined) {
      response.writeHead(404).end();
    } else {
      sendBytes(response, { bytes: picture.bytes, path: file }, undefined);
    }
  }
}

/** Starts the fake; `options` are the models and the key. */
export const startFakeCivitai = async (options: FakeCivitaiOptions): Promise<FakeCivitai> => {
  const fake = new FakeCivitaiServer(options);
  fake.baseUrl = await listenLocal(fake.server);
  return fake;
};

/** A `fetch` that sends Civitai's two hosts to the fake and every other address to `other` (the fake Hugging Face's, which refuses what it does not serve). */
export const routedFetch =
  (civitai: FakeCivitai, other: typeof fetch): typeof fetch =>
  (input, init) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return CIVITAI_HOSTS.test(href) ? civitai.fetch(input, init) : other(input, init);
  };

/**
 * The hub overrides that make a studio reach the fake Civitai: the hub's `fetch` (the pictures of Civitai's image host too) is {@link routedFetch} over
 * `other`, the Civitai client has the fake's own `fetch`, and its 429 wait does not wait (the clock of such a test is its own).
 */
export const civitaiDoors = (
  civitai: FakeCivitai,
  other: typeof fetch,
): { fetch: typeof fetch; civitai: { fetch: typeof fetch; sleep: () => Promise<void> } } => ({
  fetch: routedFetch(civitai, other),
  civitai: { fetch: civitai.fetch, sleep: () => Promise.resolve() },
});
