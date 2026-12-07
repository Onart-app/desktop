import { z } from 'zod';

/**
 * Where a third-party package comes from: the JavaScript packages the studio, the shell and the SPA ship (`npm`, pnpm's
 * production trees), the Python packages of the engine (`python`, the engine's lock files) or a program the installer ships
 * as it is (`bundled`, such as uv).
 */
export const THIRD_PARTY_SOURCES = ['npm', 'python', 'bundled'] as const;

/**
 * A page a row of «Подяки» opens: http(s) only. The links come from the registries' metadata, which the packages' authors
 * write, and the SPA renders them as links: a `javascript:` or `file:` one would run or open on the studio's own page.
 */
export const ThirdPartyUrlSchema = z.url({ protocol: /^https?$/ });

/** One third-party package of the list «Подяки» shows: its name, the version(s) shipped, its SPDX-style licence and a page. */
export const ThirdPartyPackageSchema = z.object({
  name: z.string().min(1),
  /** The versions shipped, joined by «, » when more than one. */
  version: z.string().min(1),
  /** The licence as the package declares it (`MIT`, `Apache-2.0`, `(MIT OR CC0-1.0)`); `Unknown` when it declares none. */
  license: z.string().min(1),
  url: ThirdPartyUrlSchema,
  source: z.enum(THIRD_PARTY_SOURCES),
});
/** One third-party package of the generated list. */
export type ThirdPartyPackage = z.infer<typeof ThirdPartyPackageSchema>;

/**
 * `third-party.json`, the file the build generates from the dependency trees and the SPA serves beside its pages: the packages,
 * sorted by name. The catalog models are not in it: the catalog shows each with its licence.
 */
export const ThirdPartyListSchema = z.object({
  packages: z.array(ThirdPartyPackageSchema),
});
/** The generated list of third-party packages. */
export type ThirdPartyList = z.infer<typeof ThirdPartyListSchema>;
