import { base } from './api-base.ts';
import { CloudCheckInputSchema, CloudCheckSchema } from './remote-provider.ts';
import { CloudSpendSchema } from './remote-price.ts';

/**
 * The `cloud` group of the API: the money side of the models that run on other servers. The key, the switch, the limit and the month's
 * sum are `settings.get` / `settings.set`; here is what the studio spent, and the check of a connection.
 */
export const cloudProcedures = {
  /**
   * This calendar month's paid calls (in the PC's time), newest first, and their sum. Each entry is the studio's own estimate of a
   * call the provider accepted, `charged` when its frame arrived and `maybe` when it ended any other way, never the provider's
   * invoice. Reads the record only. Any host.
   */
  spend: base.output(CloudSpendSchema),
  /**
   * Asks a service on a protocol for its models (`GET {address}/models` with the key as a bearer, within 15 seconds) and answers them in
   * the service's order. A refused key (401 or 403) is `PROVIDER_FAILED` with the reason `auth`, an unreachable service or one past the
   * time the same with `unreachable` or `timeout`; a 404 answers `{ listed: false, models: [] }`. Stores nothing; the key is never in the
   * answer or an error. This PC only: the key is his.
   */
  check: base.input(CloudCheckInputSchema).output(CloudCheckSchema),
};
