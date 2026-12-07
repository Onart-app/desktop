/**
 * Loads a live preview ready to show: fetches `url`, decodes the picture, and returns an object URL
 * for an `<img>` — so the picture on screen is swapped for the next one only once the next one can be drawn
 * (no blank frame between them), and the studio's `no-store` answer is fetched once, not again by the `<img>`.
 * Resolves `null` for anything that does not work (a 204 after the job ended, a network error, bytes that are
 * not an image, an abort, a browser without object URLs): the caller shows no picture then. The caller revokes
 * the URL (`URL.revokeObjectURL`) when it stops showing it.
 */
export async function loadPreviewImage(url: string, signal?: AbortSignal): Promise<string | null> {
  let objectUrl: string | null = null;
  try {
    const response = await fetch(url, signal === undefined ? {} : { signal });
    if (!response.ok || response.status === 204) {
      return null;
    }
    objectUrl = URL.createObjectURL(await response.blob());
    const image = new Image();
    image.src = objectUrl;
    await image.decode();
    if (signal?.aborted === true) {
      URL.revokeObjectURL(objectUrl);
      return null;
    }
    return objectUrl;
  } catch {
    if (objectUrl !== null) {
      URL.revokeObjectURL(objectUrl);
    }
    return null;
  }
}
