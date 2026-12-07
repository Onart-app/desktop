import type { LicenseCommercial } from '@onart/contracts';

// What a Hugging Face repo's licence code allows: the one class every catalog row and card says, so the window draws a word
// the studio judged and keeps no table of licences of its own. Pure.

/** Licence codes whose class is known; anything else is `unknown` until the table learns it. */
const KNOWN: Readonly<Record<string, LicenseCommercial>> = {
  'apache-2.0': 'yes',
  mit: 'yes',
  'bsd-2-clause': 'yes',
  'bsd-3-clause': 'yes',
  isc: 'yes',
  unlicense: 'yes',
  'cc0-1.0': 'yes',
  'cc-by-4.0': 'yes',
  'cc-by-sa-4.0': 'yes',
  'mpl-2.0': 'yes',
  'gpl-3.0': 'yes',
  'lgpl-3.0': 'yes',
  'agpl-3.0': 'yes',
  openrail: 'restricted',
  'openrail++': 'restricted',
  'creativeml-openrail-m': 'restricted',
  'bigscience-openrail-m': 'restricted',
  'bigscience-bloom-rail-1.0': 'restricted',
  gemma: 'restricted',
  llama2: 'restricted',
  llama3: 'restricted',
  'llama3.1': 'restricted',
  'llama3.2': 'restricted',
  'llama3.3': 'restricted',
  qwen: 'restricted',
  deepseek: 'restricted',
  'flux-1-dev-non-commercial-license': 'no',
  'qwen-research': 'no',
  // Civitai's own codes (the studio's reading of a model's `allowCommercialUse`)
  'civitai-sell': 'yes',
  'civitai-use': 'outputs',
  'civitai-none': 'no',
};

/** A code that says it is for non-commercial or research use only. */
const NON_COMMERCIAL = /(^|[-_.])(nc|non-?commercial|research)([-_.]|$)/;

/** The class of a licence by its code, as the repo gives it (case and spaces do not matter). */
export function licenseClassOf(code: string): LicenseCommercial {
  const key = code.trim().toLowerCase();
  return KNOWN[key] ?? (NON_COMMERCIAL.test(key) ? 'no' : 'unknown');
}

/** `{ licenseClass }` for a repo that names a licence, else nothing: the field the rows and cards carry. */
export const licenseClassField = (
  code: string | undefined,
): { licenseClass?: LicenseCommercial } =>
  code === undefined ? {} : { licenseClass: licenseClassOf(code) };
