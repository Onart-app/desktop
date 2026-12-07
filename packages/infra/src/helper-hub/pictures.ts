import { cancelBody, readSlice } from '../hub/hf-body.ts';
import { hubFailure } from '../hub/hf-errors.ts';

/** The longest example picture read: the same cap as every hub picture. */
const MAX_PICTURE_BYTES = 30 * 1024 * 1024;
/** The most redirects followed, each one checked as the first address was. */
const MAX_HOPS = 4;

/**
 * The hosts OpenModelDB's example pictures sit on (its own thumbnails and the image sites its authors post before-and-after pairs to), as
 * a host or a parent domain. An address on any other host is never fetched.
 */
const PICTURE_HOSTS = [
  'openmodeldb.info',
  'imgsli.com',
  'slow.pics',
  'imgbox.com',
  'imgur.com',
  'ibb.co',
  'imgdiff.net',
  'github.com',
  'githubusercontent.com',
] as const;

/** Whether `url` is an https address with no user info on one of {@link PICTURE_HOSTS}. */
export function isPictureUrl(url: string): boolean {
  try {
    const { protocol, username, password, hostname } = new URL(url);
    return (
      protocol === 'https:' &&
      username === '' &&
      password === '' &&
      PICTURE_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`))
    );
  } catch {
    // not an address: nothing to fetch
    return false;
  }
}

/** What `makeHelperPictures` takes. */
export interface HelperPicturesOptions {
  /** Node's `fetch`; tests pass their own. */
  fetch?: typeof fetch;
  /** One call may take this long; 30 s. */
  timeoutMs?: number;
}

/** The fetch of the helper catalog's example pictures. */
export interface HelperPictures {
  /** Whether {@link HelperPictures.image} may fetch `url`: an https address on a known picture host. */
  accepts(url: string): boolean;
  /**
   * The bytes of the picture at `url`. Redirects are followed by hand and each target must be an accepted address; the answer must be an
   * image of at most 30 MB. Anonymous: no header of the studio's goes with it.
   * @throws {AppError} `INTERNAL` with `details.reason` `format` (a host or an answer that is no picture), `http`, `too-large`, `offline` or `cancelled`.
   */
  image(url: string, signal?: AbortSignal): Promise<Uint8Array>;
}

/** The picture fetch for the helper catalog: OpenModelDB's examples live on hosts that are not Hugging Face's, so the hub client never reaches them. */
export function makeHelperPictures(options: HelperPicturesOptions = {}): HelperPictures {
  const send = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 30_000;

  const hop = async (url: string, signal: AbortSignal): Promise<Response> => {
    try {
      return await send(url, {
        headers: { accept: 'image/*', 'user-agent': 'Onart' },
        signal,
        redirect: 'manual',
      });
    } catch (error) {
      throw hubFailure('offline', 'The picture host cannot be reached', {}, error);
    }
  };

  return {
    accepts: isPictureUrl,
    image: async (url, caller) => {
      const signal =
        caller === undefined
          ? AbortSignal.timeout(timeoutMs)
          : AbortSignal.any([caller, AbortSignal.timeout(timeoutMs)]);
      let target = url;
      for (let hops = 0; hops <= MAX_HOPS; hops += 1) {
        if (!isPictureUrl(target)) {
          throw hubFailure(
            'format',
            'Refused a picture address on a host that is not a picture host',
          );
        }
        const response = await hop(target, signal);
        const location = response.headers.get('location');
        if (response.status >= 300 && response.status < 400 && location !== null) {
          await cancelBody(response);
          target = new URL(location, target).href;
          continue;
        }
        if (!response.ok) {
          await cancelBody(response);
          throw hubFailure('http', `The picture host answered ${String(response.status)}`, {
            status: response.status,
          });
        }
        if (!(response.headers.get('content-type') ?? '').toLowerCase().startsWith('image/')) {
          await cancelBody(response);
          throw hubFailure('format', 'The answer is not an image');
        }
        const { bytes, exceeded } = await readSlice(response, 0, MAX_PICTURE_BYTES);
        if (exceeded) {
          throw hubFailure('too-large', 'The picture is over 30 MB');
        }
        return bytes;
      }
      throw hubFailure('format', 'The picture host redirected too many times');
    },
  };
}
