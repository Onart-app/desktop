/**
 * Licence names as SPDX ids. Packages name a licence in many ways («MIT License», «Apache License 2.0»); the list shows the
 * SPDX id where the name has exactly one reading. A classifier that covers several licences («Apache Software License»,
 * «BSD License») and anything unknown stay as the package wrote them.
 */

/** The SPDX id of each licence, with the lowercase names that mean it and nothing else (the id itself always means it). */
const NAMES_OF: Readonly<Record<string, readonly string[]>> = {
  MIT: ['mit license'],
  'Apache-2.0': [
    'apache license 2.0',
    'apache license, version 2.0',
    'apache 2.0',
    'apache 2.0 license',
  ],
  ISC: ['isc license', 'isc license (iscl)'],
  'BSD-2-Clause': ['bsd 2-clause license', 'bsd-2-clause license', '2-clause bsd license'],
  'BSD-3-Clause': ['bsd 3-clause license', 'bsd-3-clause license', '3-clause bsd license'],
  'MPL-2.0': ['mozilla public license 2.0 (mpl 2.0)'],
  'LGPL-3.0-only': ['gnu lesser general public license v3 (lgplv3)'],
  'PSF-2.0': ['python software foundation license'],
};

const SPDX_BY_NAME: ReadonlyMap<string, string> = new Map(
  Object.entries(NAMES_OF).flatMap(([id, names]) =>
    [id, ...names].map((name): [string, string] => [name.toLowerCase(), id]),
  ),
);

/** The SPDX id `license` names exactly (as an id in any letter case, or by one of its known names); undefined when it names none. */
export const exactSpdxId = (license: string): string | undefined =>
  SPDX_BY_NAME.get(license.trim().toLowerCase());

/** `license` as an SPDX id when its name has exactly one reading; as written otherwise. */
export const spdxId = (license: string): string => exactSpdxId(license) ?? license;
