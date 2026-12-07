import { describe, expect, it } from 'vitest';

import { nodeList } from './next-wave-kit.ts';
import { DEFAULTS_TABLE, RESEARCH_SET } from './research-set.ts';
import { defaultsDifferences, runSurvey, surveyReport, surveyTemplate } from './survey.ts';
import { input, link, loadFixture, node, simpleT2i, workflow } from './testing.ts';

import type { IndexEntry, UiWorkflow } from '../../packages/core/src/template-catalog/index.ts';
import type { TemplateStore } from './templates.ts';

const fixture = loadFixture();

const proposal = (over: Partial<Parameters<typeof defaultsDifferences>[1]> = {}) => ({
  steps: 8,
  cfg: 1,
  sampler: 'res_multistep',
  scheduler: 'simple',
  width: 1024,
  height: 1024,
  grid: 16,
  negative: undefined,
  ...over,
});

describe('the research table', () => {
  it('has 38 distinct templates and 17 hand-read rows, all of them in the set', () => {
    expect(RESEARCH_SET).toHaveLength(38);
    expect(new Set(RESEARCH_SET).size).toBe(38);
    expect(Object.keys(DEFAULTS_TABLE)).toHaveLength(17);
    for (const name of Object.keys(DEFAULTS_TABLE)) {
      expect(RESEARCH_SET).toContain(name);
    }
  });

  it('compares a proposal with the row of its template', () => {
    expect(defaultsDifferences('image_z_image_turbo', proposal())).toEqual([]);
    expect(
      defaultsDifferences('image_z_image_turbo', proposal({ steps: 9, sampler: 'euler' })),
    ).toEqual(['steps 9 (research: 8)', 'sampler euler (research: res_multistep)']);
    expect(
      defaultsDifferences(
        'sdxlturbo_example',
        proposal({
          steps: 1,
          sampler: 'euler_ancestral',
          scheduler: undefined,
          width: 512,
          height: 512,
        }),
      ),
    ).toEqual([]);
    expect(defaultsDifferences('not_a_row', proposal())).toEqual(['no row in the research table']);
  });
});

describe('surveyTemplate', () => {
  it('binds a plain workflow and reports its proposed defaults', () => {
    const line = surveyTemplate('toy', simpleT2i(), fixture);
    expect(line).toMatchObject({
      name: 'toy',
      bound: true,
      proposal: { steps: 25, cfg: 7, sampler: 'dpmpp_2m' },
    });
  });

  it('reports the first refusal and how many more there are', () => {
    const ui = simpleT2i();
    const broken = {
      ...ui,
      nodes: (ui.nodes ?? []).map((n) => (n.id === 2 || n.id === 3 ? { ...n, mode: 2 } : n)),
    };
    expect(surveyTemplate('toy', broken, fixture)).toMatchObject({
      name: 'toy',
      bound: false,
      reason: 'muted CLIPTextEncode 2 (+1 more)',
    });
  });

  it('reports a binder refusal after a clean conversion', () => {
    const ui = simpleT2i();
    const noOutput = { ...ui, nodes: (ui.nodes ?? []).filter((n) => n.type !== 'SaveImage') };
    const line = surveyTemplate('toy', noOutput, fixture);
    expect(line).toMatchObject({ bound: false });
    expect(line.bound ? '' : line.reason).toMatch(/^no-output/);
  });
});

describe('surveyReport', () => {
  it('prints one line per template, the count and the comparison with the table', () => {
    const lines = surveyReport([
      { name: 'image_z_image_turbo', bound: true, proposal: proposal() },
      {
        name: 'flux2',
        bound: false,
        reason: 'class-not-allowed BasicGuider 98:22',
        refusals: [],
      },
      { name: 'image_ovis_text_to_image', bound: true, proposal: proposal({ steps: 21 }) },
    ]);
    expect(lines).toEqual([
      'bound   image_z_image_turbo  8 steps, cfg 1, res_multistep/simple, 1024x1024',
      'refused flux2  class-not-allowed BasicGuider 98:22',
      'bound   image_ovis_text_to_image  21 steps, cfg 1, res_multistep/simple, 1024x1024',
      'survey: 2 bound of 3',
      'defaults differ from the research table:\n  image_ovis_text_to_image: steps 21 (research: 20)\n  image_ovis_text_to_image: cfg 1 (research: 5)\n  image_ovis_text_to_image: sampler res_multistep (research: euler)',
    ]);
  });
});

/** A text-to-image workflow whose sampler starts on the latent of a loaded picture, with `extra` nodes lying about. */
function editing(extra: ReturnType<typeof node>[] = [], muted = false): UiWorkflow {
  const base = simpleT2i();
  return workflow(
    [
      ...(base.nodes ?? []).map((one) => (muted && one.id === 2 ? { ...one, mode: 2 } : one)),
      node(10, 'LoadImage', ['pic.png', 'image']),
      node(13, 'VAEEncode', undefined, { inputs: [input('pixels', 52), input('vae', 53)] }),
      ...extra,
    ],
    [
      ...((base.links ?? []) as readonly (readonly unknown[])[]).filter((one) => one[0] !== 35),
      link(52, [10, 0], [13, 0]),
      link(53, [1, 2], [13, 1]),
      link(35, [13, 0], [4, 3]),
    ],
  );
}

describe('runSurvey', () => {
  const row = (name: string, over: Partial<IndexEntry> = {}): IndexEntry => ({
    name,
    mediaType: 'image',
    ...over,
  });
  const files: Record<string, UiWorkflow> = {
    toy_edit: editing(),
    toy_outpaint: editing([node(20, 'ImagePadForOutpaint', [0, 0, 64, 0, 0])]),
    toy_muted: editing([], true),
    toy_closed: editing(),
  };
  const store: TemplateStore = {
    index: new Map(
      [
        row('toy_edit'),
        row('toy_outpaint'),
        row('toy_muted'),
        row('toy_closed', { openSource: false }),
      ].map((one) => [one.name, one]),
    ),
    versionOf: () => '0.0.0',
    workflow: (name) => Promise.resolve({ ui: files[name] ?? simpleT2i(), sha256: '' }),
    thumbnail: () => Promise.reject(new Error('no thumbnails here')),
  };

  it('walks the research set and every other open image template, with the kind and the verdict of each', async () => {
    const lines = await runSurvey(store, nodeList);
    expect(lines).toHaveLength(RESEARCH_SET.length + 3);
    const report = surveyReport(lines);
    expect(report.filter((one) => one.includes('toy_'))).toEqual([
      'bound   toy_edit [edit]  25 steps, cfg 7, dpmpp_2m/karras, 1024x1024',
      'bound   toy_outpaint [outpaint]  25 steps, cfg 7, dpmpp_2m/karras, 1024x1024',
      'refused toy_muted [edit]  muted CLIPTextEncode 2',
    ]);
  });
});
