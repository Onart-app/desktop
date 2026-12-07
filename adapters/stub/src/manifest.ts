import { ManifestSchema } from '@onart/contracts';

import manifestJson from '../manifest.json' with { type: 'json' };

import type { Manifest } from '@onart/contracts';

/**
 * The stub adapter's `manifest.json`, validated by the contracts schema when the module
 * loads: a broken manifest fails the server's start, not a job.
 */
export const manifest: Manifest = ManifestSchema.parse(manifestJson);
