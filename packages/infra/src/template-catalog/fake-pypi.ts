import { createHash } from 'node:crypto';

import { makeZip } from './make-zip.ts';

/** One release of the templates package the fake serves. */
export interface FakeRelease {
  readonly version: string;
  /** The rows of `index.json` (one category). */
  readonly rows: readonly object[];
  /** The workflow files by template name. */
  readonly workflows: Readonly<Record<string, unknown>>;
}

/** A fake PyPI that serves the templates wheel; never imported by product code. */
export interface FakePypi {
  readonly fetch: typeof fetch;
  /** Makes `release` the latest. */
  publish(release: FakeRelease): void;
  /** While set, every call fails as a network error does. */
  offline: boolean;
  /** While set, PyPI lists a sha256 the wheel does not have. */
  wrongSha: boolean;
  /** The URLs asked so far. */
  readonly calls: string[];
}

const PACKAGE = 'comfyui-workflow-templates-json';
const FOLDER = 'comfyui_workflow_templates_json/templates/';

/** The wheel of a release. */
const wheelOf = (release: FakeRelease): Uint8Array =>
  makeZip({
    [`${FOLDER}index.json`]: JSON.stringify([{ moduleName: 'default', templates: release.rows }]),
    ...Object.fromEntries(
      Object.entries(release.workflows).map(([name, ui]) => [
        `${FOLDER}${name}.json`,
        JSON.stringify(ui),
      ]),
    ),
  });

/** A fake PyPI with no release yet; `publish` one. */
export function makeFakePypi(): FakePypi {
  let latest: { release: FakeRelease; wheel: Uint8Array } | undefined;
  const pypi: FakePypi = {
    offline: false,
    wrongSha: false,
    calls: [],
    publish(release) {
      latest = { release, wheel: wheelOf(release) };
    },
    fetch: (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      pypi.calls.push(url);
      if (pypi.offline || latest === undefined) {
        return Promise.reject(new TypeError('fetch failed'));
      }
      if (url === `https://pypi.org/pypi/${PACKAGE}/json`) {
        const sha256 = pypi.wrongSha
          ? '0'.repeat(64)
          : createHash('sha256').update(latest.wheel).digest('hex');
        return Promise.resolve(
          Response.json({
            info: { version: latest.release.version },
            urls: [
              {
                packagetype: 'bdist_wheel',
                filename: `x-${latest.release.version}-py3-none-any.whl`,
                url: `https://files.test/${latest.release.version}.whl`,
                digests: { sha256 },
              },
            ],
          }),
        );
      }
      return Promise.resolve(new Response(latest.wheel));
    },
  };
  return pypi;
}
