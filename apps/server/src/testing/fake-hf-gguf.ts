/**
 * The GGUF repos of the LLM hub's tests and of the world's `llm` presets: the curated Qwen3.5-4B (two quants
 * and a vision projector), the curated Gemma 4 E4B (one quant, a projector and a picture), a trusted author's text model, a
 * stranger's repo (listed all the same, silent about its author) and a stranger's repo of an architecture newer than the engine. The files are real GGUF headers (`makeFakeGguf`) padded to different
 * lengths, so each has its own size and sha256; no file holds a model.
 */
import { makeFakeGguf } from '@onart/infra/testing';

import type { FakeGgufSpec } from '@onart/infra/testing';
import type { FakeRepo } from './fake-hf.ts';

/** The curated Qwen repo of the shortlist. */
export const QWEN_REPO = 'unsloth/Qwen3.5-4B-GGUF';
/** The curated Gemma repo of the shortlist. */
export const GEMMA_REPO = 'unsloth/gemma-4-E4B-it-GGUF';
/** An allow-listed author's repo that is not on the shortlist. */
export const OTHER_REPO = 'bartowski/Tiny-Chat-GGUF';
/** A repo by an author the studio does not know: listed, silent about its author. */
export const STRANGER_REPO = 'someone/abliterated-GGUF';
/** A repo whose architecture the pinned llama-server does not know: listed with the reason it needs a newer engine. */
export const NEWER_REPO = 'someone/Zenith-9B-GGUF';

/** A gated repo by an allow-listed author: listed with its download locked until a Hugging Face token is stored. */
export const GATED_REPO = 'bartowski/Gated-Chat-GGUF';
/** The one quant of {@link GATED_REPO}. */
export const GATED_QUANT = 'Gated-Chat-Q4_K_M.gguf';

/** The header facts of the Qwen3.5-4B family (8 of its 32 layers hold a full attention KV cache). */
const QWEN_SPEC: FakeGgufSpec = {
  architecture: 'qwen35',
  name: 'Qwen3.5 4B',
  sizeLabel: '4B',
  license: 'apache-2.0',
  blockCount: 32,
  contextLength: 262_144,
  embeddingLength: 2560,
  headCount: 16,
  headCountKv: 4,
  keyLength: 256,
  valueLength: 256,
  fullAttentionInterval: 4,
};

const GEMMA_SPEC: FakeGgufSpec = {
  architecture: 'gemma4',
  name: 'Gemma 4 E4B',
  sizeLabel: '4B',
  license: 'gemma',
  blockCount: 34,
  contextLength: 131_072,
  embeddingLength: 2560,
  headCount: 8,
  headCountKv: 2,
  keyLength: 256,
  valueLength: 256,
};

const PROJECTOR_SPEC: FakeGgufSpec = {
  architecture: 'clip',
  projector: { hasVisionEncoder: true, type: 'qwen3vl_merger' },
};

const bytes = (spec: FakeGgufSpec, padTo: number): Buffer =>
  Buffer.from(makeFakeGguf({ ...spec, padTo }));

/** The bytes of a file the hub tests put on disk by hand (the hand-placed Qwen and its projector). */
export const qwenQ6Bytes = (): Buffer => bytes(QWEN_SPEC, 70_000);
/** The projector that goes with the hand-placed Qwen. */
export const qwenProjectorBytes = (): Buffer => bytes(PROJECTOR_SPEC, 30_000);

/** A 1 x 1 PNG: the picture of Gemma's card. */
const CHART = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

/** A Gemma 4 E4B quant the world places by hand beside the Qwen pair (a different length from the repo's own file). */
export const gemmaQ4Bytes = (): Buffer => bytes(GEMMA_SPEC, 65_000);

const FOUR_B = { likes: 1200, tags: ['gguf', 'text-generation'] } as const;

/**
 * The README of Gemma's card, in the shapes real cards use: front matter, a relative picture, a nested list, an HTML table with group
 * rows, a GitHub table too wide for the page, code, an alert, and what a stranger could put in (a script, a style, a frame, a script link).
 */
const GEMMA_README = `---
license: gemma
tags:
- gguf
---
# Gemma 4 E4B

![chart](images/chart.png)

Quantised builds of Gemma 4 E4B for llama.cpp. See [the notes](docs/NOTES.md) or [the maker](https://ai.google.dev/gemma).

## Highlights

- Fast on one GPU
- Context
  - 131,072 tokens natively
  - longer with rope scaling
    1. needs more memory
    2. slower prompts
- Vision through the projector

## Benchmarks

<table>
<thead><tr><th></th><th>Gemma 4 E4B</th><th>Gemma 3 4B</th><th>Qwen3.5-4B</th></tr></thead>
<tbody>
<tr><td colspan="4" style="background:#7c3aed;color:#fff">Knowledge &amp; STEM</td></tr>
<tr><td>MMLU-Pro</td><td>69.4</td><td>61.2</td><td>79.1</td></tr>
<tr><td>GPQA Diamond</td><td>58.0</td><td>49.7</td><td>76.2</td></tr>
<tr><td colspan="4" style="background:#7c3aed;color:#fff">Instruction Following</td></tr>
<tr><td>IFEval</td><td>86.1</td><td>80.4</td><td>89.8</td></tr>
</tbody>
</table>

## Quants

| Quant | Size | Quality | Speed | Memory | Context | Vision | Tools | Notes | Best for | Avoid for | Source |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Q4_K_M | 2.6 GB | good | fast | 3.4 GB | 131k | yes | yes | the default pick for most cards | chat and vision | long code | unsloth |
| Q6_K | 3.5 GB | very good | medium | 4.3 GB | 131k | yes | yes | close to the original | writing | small cards | unsloth |

## Run

\`\`\`shell
llama-server -m gemma-4-E4B-it-Q4_K_M.gguf -c 8192
\`\`\`

> [!Note]
> Thinking is off by default; send \`enable_thinking\` to turn it on.

<script>document.body.innerHTML = 'owned'</script><style>body { display: none }</style>
<iframe src="https://evil.example/frame"></iframe>
<a href="javascript:alert(1)" onclick="alert(2)">a link with a script</a> and <b onmouseover="alert(3)">bold</b> text.`;

/** Every repo of the fake GGUF hub, most downloaded first within an author. */
export const ggufRepos = (): FakeRepo[] => [
  {
    id: QWEN_REPO,
    ...FOUR_B,
    downloads: 9000,
    pipelineTag: 'image-text-to-text',
    license: 'apache-2.0',
    gguf: { architecture: 'qwen35', contextLength: 262_144 },
    readme: '# Qwen3.5-4B GGUF\n\nQuantised builds of Qwen3.5-4B for llama.cpp.',
    files: {
      'Qwen3.5-4B-Q4_K_M.gguf': bytes(QWEN_SPEC, 50_000),
      'Qwen3.5-4B-Q6_K.gguf': qwenQ6Bytes(),
      'mmproj-F16.gguf': qwenProjectorBytes(),
    },
  },
  {
    id: GEMMA_REPO,
    ...FOUR_B,
    downloads: 5000,
    pipelineTag: 'image-text-to-text',
    license: 'gemma',
    gguf: { architecture: 'gemma4', contextLength: 131_072 },
    readme: GEMMA_README,
    files: {
      'gemma-4-E4B-it-Q4_K_M.gguf': bytes(GEMMA_SPEC, 60_000),
      'mmproj-F16.gguf': bytes(PROJECTOR_SPEC, 25_000),
      'mmproj-BF16.gguf': bytes(PROJECTOR_SPEC, 27_000),
      'mmproj-Q8_0.gguf': bytes(PROJECTOR_SPEC, 14_000),
      'images/chart.png': CHART,
    },
  },
  {
    id: OTHER_REPO,
    likes: 30,
    downloads: 300,
    tags: ['gguf', 'text-generation'],
    license: 'mit',
    gguf: { architecture: 'llama', contextLength: 8192 },
    files: {
      'Tiny-Chat-Q4_K_M.gguf': bytes(
        { ...QWEN_SPEC, architecture: 'llama', name: 'Tiny Chat' },
        20_000,
      ),
      'mmproj-F16.gguf': bytes(PROJECTOR_SPEC, 21_000),
    },
  },
  {
    id: NEWER_REPO,
    likes: 8,
    downloads: 20,
    tags: ['gguf', 'text-generation'],
    license: 'apache-2.0',
    gguf: { architecture: 'zenith9', contextLength: 65_536 },
    files: {
      'Zenith-9B-Q4_K_M.gguf': bytes(
        { ...QWEN_SPEC, architecture: 'zenith9', name: 'Zenith 9B', sizeLabel: '9B' },
        46_000,
      ),
    },
  },
  {
    id: STRANGER_REPO,
    likes: 3,
    downloads: 40,
    tags: ['gguf', 'text-generation'],
    license: 'apache-2.0',
    gguf: { architecture: 'qwen35', contextLength: 32_768 },
    files: {
      'abliterated-Q4_K_M.gguf': bytes({ ...QWEN_SPEC, name: 'Abliterated' }, 45_000),
    },
  },
];

/**
 * The gated repo (a licence to accept on the site): its files take the fake's token as a bearer. It is not in {@link ggufRepos}, so a
 * test adds it when it wants one; the test world lists it beside its gated LoRA.
 */
export const gatedGgufRepo = (): FakeRepo => ({
  id: GATED_REPO,
  gated: 'auto',
  likes: 15,
  downloads: 200,
  tags: ['gguf', 'text-generation'],
  license: 'apache-2.0',
  gguf: { architecture: 'llama', contextLength: 8192 },
  readme: '# Gated Chat\n\nA chat model the author shares after a licence is accepted on the site.',
  files: {
    [GATED_QUANT]: bytes({ ...QWEN_SPEC, architecture: 'llama', name: 'Gated Chat' }, 24_000),
  },
});

// ---------------------------------------------------------------------------------------------------------------------
// A big catalog: the user's real one holds ~1,430 repos, so the list's pages and its refetches can be measured.

/** The allow-listed authors a big catalog is spread over (core's `ALLOWED_AUTHORS`). */
const BIG_AUTHORS = [
  'unsloth',
  'bartowski',
  'lmstudio-community',
  'ggml-org',
  'Qwen',
  'google',
  'mistralai',
] as const;
const BIG_FAMILIES = ['Atlas', 'Birch', 'Cobalt', 'Dune', 'Ember', 'Fjord', 'Glint', 'Harbor'];
const BIG_ARCHITECTURES = ['llama', 'qwen35', 'gemma4', 'mistral3'] as const;
/** The listed size of a repo's Q4 quant in GB; Q6 and Q8 are 1.3 and 1.7 times that. Against a 12 GB GPU and 64 GB RAM the big ones fit nowhere. */
const BIG_Q4_GB = [0.9, 1.6, 2.5, 4.1, 5.2, 8.3, 14, 22, 36, 70];
const GB = 1_000_000_000;

/** The quants' bytes: a header each, shared by every repo (the header cache is keyed by sha256, so the filler reads each once). */
const bigQuantBytes = (): Record<'Q4_K_M' | 'Q6_K' | 'Q8_0', Buffer> => ({
  Q4_K_M: bytes(QWEN_SPEC, 41_000),
  Q6_K: bytes(QWEN_SPEC, 42_000),
  Q8_0: bytes(QWEN_SPEC, 43_000),
});

/**
 * `count` more GGUF repos for the fake hub, all by allow-listed authors, distinct ids, with the listed sizes of a Q4_K_M / Q6_K / Q8_0
 * quant that range from under 1 GB to 70 GB (so the fit is mixed: full, partial and none on a 12 GB GPU), downloads, likes and
 * creation dates that sort differently, and every fifth one with a vision projector. The bytes are small and shared: only the listed
 * sizes are big, so nothing here can be downloaded to a working model. Deterministic.
 */
export const bigGgufRepos = (count: number): FakeRepo[] => {
  const quants = bigQuantBytes();
  const projector = bytes(PROJECTOR_SPEC, 22_000);
  return Array.from({ length: count }, (_, at) => {
    const author = BIG_AUTHORS[at % BIG_AUTHORS.length] ?? 'unsloth';
    const family = BIG_FAMILIES[at % BIG_FAMILIES.length] ?? 'Atlas';
    const q4 = (BIG_Q4_GB[(at * 7) % BIG_Q4_GB.length] ?? 4) * GB;
    const stem = `${family}-${String(at)}`;
    const vision = at % 5 === 0;
    const day = String(1 + (at % 28)).padStart(2, '0');
    const month = String(1 + (at % 9)).padStart(2, '0');
    return {
      id: `${author}/${stem}-GGUF`,
      likes: (at * 131) % 2000,
      downloads: 10 + ((at * 7919) % 90_000),
      createdAt: `2026-${month}-${day}T10:00:00.000Z`,
      tags: ['gguf', 'text-generation'],
      license: 'apache-2.0',
      gguf: {
        architecture: BIG_ARCHITECTURES[at % BIG_ARCHITECTURES.length] ?? 'llama',
        contextLength: 8192 * (1 + (at % 8)),
      },
      files: {
        [`${stem}-Q4_K_M.gguf`]: quants.Q4_K_M,
        [`${stem}-Q6_K.gguf`]: quants.Q6_K,
        [`${stem}-Q8_0.gguf`]: quants.Q8_0,
        ...(vision ? { 'mmproj-F16.gguf': projector } : {}),
      },
      sizes: {
        [`${stem}-Q4_K_M.gguf`]: Math.round(q4),
        [`${stem}-Q6_K.gguf`]: Math.round(q4 * 1.3),
        [`${stem}-Q8_0.gguf`]: Math.round(q4 * 1.7),
        ...(vision ? { 'mmproj-F16.gguf': Math.round(0.6 * GB) } : {}),
      },
    };
  });
};
