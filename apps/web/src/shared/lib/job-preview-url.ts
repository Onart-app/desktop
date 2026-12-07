import type { JobId } from '@onart/contracts';

/**
 * The URL of a running job's live preview: `GET /jobs/<id>/preview?rev=<n>` on the studio the
 * page came from. `revision` is `JobProgress.preview`; it only makes the URL change when the picture does (the
 * studio answers the latest picture, never cached), so a tile knows when to fetch again.
 */
export function jobPreviewUrl(id: JobId, revision: number): string {
  return `/jobs/${id}/preview?rev=${String(revision)}`;
}
