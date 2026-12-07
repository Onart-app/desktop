import { createHash } from 'node:crypto';

import { checkAdapter, checkGraph, isUrlVariant } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeTemplateAdapter } from './adapter.ts';
import { buildTemplateGraph } from './build-job.ts';
import { canonicalGraph } from '@onart/contracts';
import {
  manifestChoices,
  modeJobs,
  offeredNameJobs,
  outputSizeOf,
  swapEffects,
  swapJob,
  variantPicks,
} from './fixtures/entry-checks.ts';
import { defaultJob } from './fixtures/jobs.ts';
import { QWEN_ID, QWEN_MODE_JOBS } from './fixtures/qwen-jobs.ts';
import { sentinelViolations } from './fixtures/sentinel.ts';
import fixtureJson from './fixtures/object-info.json' with { type: 'json' };
import nodeListJson from '../node-lists/object-info-v0.44.2.json' with { type: 'json' };
import { GENERIC_CHECKPOINT, TEMPLATE_ADAPTERS, TEMPLATE_ENTRIES } from './index.ts';

import type { ObjectInfoFixture, TemplateEntry } from '@onart/contracts';

const fixture = fixtureJson as unknown as ObjectInfoFixture;
/** The whole node list of the engine: the fixture above keeps the specs of the converter's classes only. */
const nodeList = nodeListJson as unknown as ObjectInfoFixture;

/**
 * The review pin of every entry: the manifest `version` and the sha256 of the graph's canonical JSON. A
 * regenerated entry with another graph fails here until its version is bumped and this row is updated in the same commit.
 */
const PINS: Record<string, { version: string; graphSha256: string }> = {
  'anima-preview': {
    version: '1.0.0',
    graphSha256: 'a6443782546fe42d898103609120e5b3dd5b56a8663a87d5fe18e6a8546225d3',
  },
  'flux1-dev': {
    version: '1.0.0',
    graphSha256: '419c5655b4964da1ca6ba604af85132d83a4935c0dc6047f56aa7bd3622a6cb1',
  },
  'flux1-krea-dev': {
    version: '1.0.0',
    graphSha256: 'a647b7722fba4dc17786133918280117058cb8d735f3fd06777dccbb91f61e2a',
  },
  'flux1-schnell': {
    version: '1.0.0',
    graphSha256: '00afef205120de5c9702756dd3923a9bc132cf4f7bd6211d54a9c9be5bd83c2a',
  },
  'hidream-i1-dev': {
    version: '1.0.0',
    graphSha256: '73b2de5f645ef6dbd203bec959c3867c440d02bf18e034cfa18e26e9561b1735',
  },
  'hidream-i1-fast': {
    version: '1.0.0',
    graphSha256: '66e7fab7dceb577cced4cc980c6f4115e77dbf22565daa6d966daec94d7addb5',
  },
  'hidream-i1-full': {
    version: '1.0.0',
    graphSha256: 'ffd46e6f4a6c7e94341d04e9d02255e2c6bb4527ef9f55863fa35012cd29e2cd',
  },
  'image-qwen-image-2-1-turbo-t2i': {
    version: '1.0.0',
    graphSha256: 'f49a762e6752deb417cc305179661813f0f8bc3e030203383643e845ab981f0f',
  },
  omnigen2: {
    version: '1.0.0',
    graphSha256: '6f01d39bec7928c976660ed34aab8a14c55661ed87933a49d056ce9f2bb720e5',
  },
  'ovis-image': {
    version: '1.0.0',
    graphSha256: 'd0a0aa4737e14439f9c3defb7e7fc33f2befa41b8053b099dd363f1c15839ae8',
  },
  'qwen-image-2.1': {
    version: '1.2.0',
    graphSha256: '557483a5453993e046a27bc17e811aafe61cc59e55adf98063396fa1147374f5',
  },
  'sd35-large': {
    version: '1.0.0',
    graphSha256: 'f22f655f6851feb30eb6aee50682ba9141b5f2d62b3816687b73fc2cab6a4eca',
  },
  'sdxl-base': {
    version: '1.0.0',
    graphSha256: 'db811b5aed1934eff3fd872fdcafa14f65928ae63923bac2683c006faf355798',
  },
  'sdxl-turbo': {
    version: '1.0.0',
    graphSha256: 'e64fd978ddbe3e04f0b5074c95a5b91e8879248d1b209debc5f6d8d7c8cd2ebb',
  },
  'z-image-turbo': {
    version: '1.0.0',
    graphSha256: 'beee74e027f8b2bd7d2ecdf8af538c3be1a81f1575187afbdfc38bbcc9fd601d',
  },
};

/** The modes the anchors of an entry's graph allow, in order: only an encoder with picture slots adds `edit` and `ref`. */
const MODES: Record<string, string[]> = {
  'qwen-image-2.1': ['t2i', 'edit', 'ref', 'img2img', 'inpaint'],
  'image-qwen-image-2-1-turbo-t2i': ['t2i', 'edit', 'ref', 'img2img', 'inpaint'],
};

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

it('has an entry per pin row and a pin row per entry', () => {
  expect(TEMPLATE_ENTRIES.map((entry) => entry.manifest.id).sort()).toEqual(
    Object.keys(PINS).sort(),
  );
  expect(TEMPLATE_ADAPTERS.map((adapter) => adapter.manifest.id)).toEqual(
    TEMPLATE_ENTRIES.map((entry) => entry.manifest.id),
  );
});

describe.each(TEMPLATE_ENTRIES)('entry $manifest.id', (entry) => {
  const { manifest, bindings } = entry;
  const adapter = makeTemplateAdapter(entry);
  const job = defaultJob(manifest);

  it('is a catalog model of the pinned template package, with the modes its anchors allow', () => {
    expect(manifest.catalog).toMatchObject({
      source: 'template',
      template: { package: 'comfyui-workflow-templates' },
    });
    expect(Object.keys(manifest.modes)).toEqual(
      MODES[manifest.id] ?? ['t2i', 'img2img', 'inpaint'],
    );
    expect(manifest.engine).toBe('comfy');
  });

  it('passes the adapter contract check (variants, files-default, size, seed)', () => {
    expect(
      checkAdapter(adapter, manifest, {
        outputSize: (built, one) => outputSizeOf(entry, built.payload, one),
      }),
    ).toEqual([]);
  });

  it("builds a graph the engine's node specs accept, for the default job and for every variant", () => {
    const jobs = [job, ...variantPicks(entry, false).map((pick) => swapJob(entry, pick))];
    for (const one of jobs) {
      expect(
        checkGraph(buildTemplateGraph(entry, one), fixture.specs, {
          runtimeChoices: new Set(),
          manifestChoices: manifestChoices(entry),
        }),
      ).toEqual([]);
    }
  });

  it('builds a graph the whole node list accepts for every mode, with its references at both ends, a picture and a mask', () => {
    for (const one of modeJobs(entry)) {
      expect(
        checkGraph(buildTemplateGraph(entry, one), nodeList.specs, {
          runtimeChoices: new Set(['LoadImage.image']),
          manifestChoices: manifestChoices(entry),
        }),
      ).toEqual([]);
    }
  });

  it("chains the job's LoRAs after the diffusion loader, and the engine's node specs accept the graph", () => {
    const loras = [
      { name: 'one.safetensors', sha256: '1'.repeat(64), strength: 0.8 },
      { name: 'two.safetensors', sha256: '2'.repeat(64), strength: -0.5 },
    ];
    const graph = buildTemplateGraph(entry, { ...job, loras });
    expect(
      checkGraph(graph, nodeList.specs, {
        runtimeChoices: new Set(['LoraLoaderModelOnly.lora_name']),
        manifestChoices: manifestChoices(entry),
      }),
    ).toEqual([]);
    const at = bindings.model ?? { node: '', output: -1 };
    const readers = Object.values(graph).filter((node) =>
      Object.values(node.inputs).some(
        (v) => Array.isArray(v) && v[0] === at.node && v[1] === at.output,
      ),
    );
    expect(readers.map((node) => node.class_type)).toEqual(['LoraLoaderModelOnly']);
  });

  it("moves each of the model's knobs to both ends of what it takes, and the node specs accept the graph", () => {
    for (const [name, knob] of Object.entries(manifest.knobs ?? {})) {
      const ends =
        knob.kind === 'number'
          ? [knob.min, knob.max]
          : knob.kind === 'switch'
            ? [false, true]
            : knob.options;
      for (const value of ends) {
        const graph = buildTemplateGraph(entry, { ...job, params: { [name]: value } });
        expect(
          checkGraph(graph, nodeList.specs, {
            runtimeChoices: new Set(),
            manifestChoices: manifestChoices(entry),
          }),
        ).toEqual([]);
      }
    }
  });

  it("leaves the entry's own graph for a job that sets no knob, and splices a node in only for a knob with no slot", () => {
    const own = Object.keys(buildTemplateGraph(entry, job));
    expect(own).toEqual(Object.keys(entry.graph));
    for (const [name, binding] of Object.entries(bindings.knobs ?? {})) {
      const knob = manifest.knobs?.[name];
      const moved = knob?.kind === 'number' ? knob.default + 1 : undefined;
      if (moved !== undefined) {
        const graph = buildTemplateGraph(entry, { ...job, params: { [name]: moved } });
        expect(Object.keys(graph).length).toBe(own.length + ('splice' in binding ? 1 : 0));
      }
    }
  });

  it('offers only samplers and schedulers the bound nodes list', () => {
    for (const one of offeredNameJobs(entry)) {
      expect(
        checkGraph(buildTemplateGraph(entry, one), fixture.specs, {
          runtimeChoices: new Set(),
          manifestChoices: manifestChoices(entry),
        }),
      ).toEqual([]);
    }
  });

  it('has the version and the graph hash the review pinned', () => {
    expect(entry.graphSha256).toBe(sha256(canonicalGraph(entry.graph)));
    expect({ version: manifest.version, graphSha256: entry.graphSha256 }).toEqual(
      PINS[manifest.id],
    );
  });

  it('builds the default job as the snapshot says', () => {
    expect(buildTemplateGraph(entry, job)).toMatchSnapshot();
  });

  it('puts each value of a job in exactly the input it is bound to and nowhere else (sentinel)', () => {
    expect(sentinelViolations(entry)).toEqual([]);
  });

  it('changes only the loader input of the role when a variant is swapped in', () => {
    for (const pick of variantPicks(entry, true)) {
      const { changed, wanted } = swapEffects(entry, pick);
      expect(changed).toEqual(wanted);
    }
  });

  it("writes the job id into the output prefix and does not change the entry's graph", () => {
    const before = canonicalGraph(entry.graph);
    const graph = buildTemplateGraph(entry, job);
    expect(graph[bindings.output]?.inputs.filename_prefix).toBe(`onart/${job.jobId}`);
    expect(canonicalGraph(entry.graph)).toBe(before);
  });
});

it('runs the generic checkpoint graph on a file of his own in a sub-folder, through the whole node list and the adapter check', () => {
  const source = GENERIC_CHECKPOINT.manifest.sources?.checkpoint;
  const [placeholder] = source?.variants ?? [];
  if (source === undefined || placeholder === undefined || isUrlVariant(placeholder)) {
    throw new Error('the generic graph has no file of his own in its checkpoint role');
  }
  const entry: TemplateEntry = {
    ...GENERIC_CHECKPOINT,
    manifest: {
      ...GENERIC_CHECKPOINT.manifest,
      sources: {
        checkpoint: {
          ...source,
          variants: [{ ...placeholder, file: 'sub dir\\Мій файл.safetensors' }],
        },
      },
    },
  };
  for (const one of modeJobs(entry)) {
    expect(
      checkGraph(buildTemplateGraph(entry, one), nodeList.specs, {
        runtimeChoices: new Set(['LoadImage.image']),
        manifestChoices: manifestChoices(entry),
      }),
    ).toEqual([]);
  }
  expect(
    checkAdapter(makeTemplateAdapter(entry), entry.manifest, {
      outputSize: (built, one) => outputSizeOf(entry, built.payload, one),
    }),
  ).toEqual([]);
});

describe('entry qwen-image-2.1, mode by mode', () => {
  const entry = TEMPLATE_ENTRIES.find((one) => one.manifest.id === QWEN_ID);
  it.each(Object.entries(QWEN_MODE_JOBS))(
    'builds its %s graph as the golden says',
    (_mode, job) => {
      expect(entry).toBeDefined();
      expect(entry === undefined ? undefined : buildTemplateGraph(entry, job)).toMatchSnapshot();
    },
  );
});
