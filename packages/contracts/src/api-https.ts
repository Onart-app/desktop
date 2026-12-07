import { base } from './api-base.ts';
import { HttpsStatusSchema } from './https.ts';

/**
 * The `https` group of the API: `status` says whether the studio serves https to other devices, the check page's
 * addresses, the fingerprint of the root a device installs and the check runs the devices posted. PC-only: a device has no
 * business with the list of the other devices' runs. The root's key is in no answer, ever.
 */
export const httpsProcedures = {
  /** Where https for other devices stands (`on`, `urls`, `root`, `checks`, newest first); nothing is made by asking. */
  status: base.output(HttpsStatusSchema),
};
