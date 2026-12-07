/** The most a template's thumbnail may weigh; they are a few tens of KiB. */
const MAX_THUMB_BYTES = 2 * 1024 * 1024;

/** A thumbnail request may take this long. */
const THUMB_TIMEOUT_MS = 30_000;

const THUMBS_URL = 'https://raw.githubusercontent.com/Comfy-Org/workflow_templates/main/templates/';

/** A template name as the index spells it; anything else never becomes part of a URL. */
const TEMPLATE_NAME = /^[\w.-]+$/;

/**
 * The first thumbnail of a template of the templates index (`<name>-1.webp`, on the index's own CDN, the GitHub repo the wheels are
 * built from). `undefined` when the template has none (404), the name is not a template name, or the file is too large; other
 * failures (offline) are thrown, so the caller may try again later.
 * @param fetchImpl Node's `fetch`; tests pass a fake CDN.
 */
export async function fetchTemplateThumb(
  fetchImpl: typeof fetch,
  name: string,
  signal?: AbortSignal,
): Promise<Uint8Array | undefined> {
  if (!TEMPLATE_NAME.test(name)) {
    return undefined;
  }
  const response = await fetchImpl(`${THUMBS_URL}${name}-1.webp`, {
    signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(THUMB_TIMEOUT_MS)]),
  });
  if (response.status === 404) {
    return undefined;
  }
  if (!response.ok) {
    throw new Error(`The templates CDN answered ${String(response.status)} for ${name}`);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  return bytes.byteLength > MAX_THUMB_BYTES ? undefined : bytes;
}
