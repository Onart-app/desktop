/**
 * The repos of the world's fake Hugging Face: 35 repos for Qwen-Image 2.1 (29 of them show in
 * the list; six are hidden by design) and four for the stub model. Weights are real safetensors headers with filler
 * data, so the studio's own verdicts (compatible / incompatible) are the real ones. Pictures are flat colours.
 */
import { makeSampleImage } from '@onart/infra/testing';

import { gatedGgufRepo } from '../fake-hf-gguf.ts';
import { kreaHeader, qwenHeader, stubHeader } from '../lora-headers.ts';
import { safetensorsBytes } from '../safetensors.ts';
import { gatedCutoutRepo, stockCutoutRepo } from './helper-repos.ts';

import type { FakeHfOptions, FakeRepo } from '../fake-hf.ts';

/** The HF base model the Qwen-Image 2.1 manifest names. */
const QWEN_BASE = 'Qwen/Qwen-Image-2.1';
/** The base the world's registry gives the stub model's `loras.hub`. */
export const STUB_BASE = 'test/stub-base';

/** The repo the loras scene downloads in full and the one it holds open. */
export const DOWNLOADED_REPO = 'acme/qwen-ink';
export const HELD_REPO = 'acme/big-qwen';
export const HELD_PATH = 'big-qwen.safetensors';

const kb = (count: number): string => 'x'.repeat(count * 1024);
const qwen = (kilobytes: number, tag: string) =>
  safetensorsBytes(qwenHeader(), `${tag}${kb(kilobytes)}`);
const old2512 = (kilobytes: number) =>
  safetensorsBytes(qwenHeader({ blocks: 60, inDim: 3072 }), `old${kb(kilobytes)}`);

const picture = (seed: number, jpeg = false, size: [number, number] = [512, 640]) =>
  makeSampleImage({ format: jpeg ? 'jpeg' : 'png', width: size[0], height: size[1], seed });

const LICENSES = ['apache-2.0', 'mit', 'other', undefined, 'creativeml-openrail-m'] as const;

/** The plain repos as `owner/name`. Index decides the rest, so the list is varied but fixed. */
const PLAIN: readonly string[] = [
  'pixelforge/qwen-pixel-art-sprites',
  'inkline-lab/anime-line-art-v3',
  'studio-nord/product-photo-studio-lighting',
  'oilhands/oil-painting-impasto',
  'isoworks/isometric-city-blocks',
  'noir-district/neon-noir-streets',
  'picturebook/childrens-book-illustration',
  'macro-eye/macro-photography-dew',
  'retro-lens/vintage-polaroid-fade',
  'archsketch/architectural-sketch-pencil',
  'flatkit/flat-vector-icon-pack',
  'edit-bench/qwen-edit-relight',
  'fashion-wire/fashion-editorial-grain',
  'kitchen-lab/food-photography-dark-moody',
  'creature-shop/concept-art-creatures',
  'minimark/logo-design-minimal',
  'edit-bench/qwen-edit-background-swap',
  'spaceyard/sci-fi-interiors-wide',
  'edo-press/ukiyo-e-woodblock-prints',
  'claymates/claymation-style-v2',
  'polycount/low-poly-3d-render',
  'chalkboard/chalkboard-doodle-diagrams',
];

/** The sample pictures of a plain repo (every third one has them) and the widget examples that name them. */
const plainPictures = async (
  index: number,
  name: string,
  files: Record<string, Buffer>,
): Promise<{ text?: string; output?: string }[]> => {
  const widget: { text?: string; output?: string }[] = [];
  const label = name.replaceAll('-', ' ');
  if (index % 3 !== 0) {
    if (index % 4 === 1) {
      widget.push({ text: `${label}, a calm street at dusk` });
    }
    return widget;
  }
  for (let n = 0; n < 1 + (index % 3); n += 1) {
    const path = `samples/${String(n + 1)}.${index % 2 === 0 ? 'png' : 'jpg'}`;
    files[path] = await picture(index * 10 + n, index % 2 !== 0, n === 1 ? [640, 512] : [512, 640]);
    widget.push({ text: `${label}, sample ${String(n + 1)}`, output: path });
  }
  return widget;
};

/** The card fields of a plain repo, decided by its index so the list is varied but fixed. */
const plainCard = (index: number, name: string) => {
  const first = name.split('-')[0] ?? name;
  const license = LICENSES[index % LICENSES.length];
  return {
    ...(license === undefined ? {} : { license }),
    ...(name.includes('edit') ? { pipelineTag: 'image-to-image' } : {}),
    tags: index === 7 ? ['lora', 'nsfw'] : ['lora'],
    ...(index % 4 === 1 ? { instancePrompt: `${first} style` } : {}),
    likes: 3 + ((index * 53) % 400),
    downloads: 40 + ((index * 977) % 20_000),
    ...(index % 5 === 2
      ? { readme: `# ${name}\n\nA LoRA for Qwen-Image.\n\nTrigger word: \`${first}\`\n` }
      : {}),
  };
};

const plainRepo = async (index: number, id: string): Promise<FakeRepo> => {
  const name = id.slice(id.indexOf('/') + 1);
  const files: Record<string, Buffer> = {
    [`${name}.safetensors`]: qwen(200 + ((index * 337) % 3800), name),
  };
  const widget = await plainPictures(index, name, files);
  return { id, ...plainCard(index, name), widget, files };
};

/** The pictures the hand-made repos share. */
interface Pictures {
  readonly fox: Buffer;
  readonly bird: Buffer;
  readonly wide: Buffer;
  readonly tall: Buffer;
}

const INK_README = [
  '---',
  'license: apache-2.0',
  '---',
  '# Ink wash',
  '![sample](images/fox.png)',
  'A [wash style](https://example.test/wash) for Qwen-Image 2.1, trained on 400 pictures of brush work.',
  'Use it at strength 0.8 to 1.0; lower values keep more of the base look.',
  'Trigger word: `inkwash`',
  // a long card: enough text that the page draws it a chunk at a time
  ...Array.from(
    { length: 16 },
    (_, at) =>
      `\n## Notes ${String(at + 1)}\n${'Brush work on rice paper keeps its edges soft where the ink is thin. '.repeat(14)}`,
  ),
].join('\n');

const LONG_NAME =
  'Qwen-Image-2.1-Ultra-Realistic-Cinematic-Portrait-Film-Grain-Lighting-Style-LoRA-v2';

/** The repos the loras scene downloads in full and shows with long names, README pictures and no pictures. */
const showcaseRepos = async (p: Pictures): Promise<FakeRepo[]> => [
  {
    id: DOWNLOADED_REPO,
    license: 'apache-2.0',
    instancePrompt: 'inkwash',
    likes: 940,
    downloads: 18_400,
    widget: [
      { text: 'inkwash, a fox in the snow', output: 'images/fox.png' },
      { text: 'inkwash, a heron at the edge of a pond', output: 'images/bird.png' },
    ],
    readme: INK_README,
    files: {
      'qwen-ink.safetensors': qwen(900, 'ink'),
      'images/fox.png': p.fox,
      'images/bird.png': p.bird,
    },
  },
  {
    // a long author and a long name: the row, the card head and the detail must truncate, not wrap
    id: `the-extraordinarily-long-organisation-name-labs/${LONG_NAME}`,
    license: 'other',
    likes: 12,
    downloads: 310,
    widget: [
      { text: 'a portrait in window light, 35mm film, heavy grain', output: 'samples/a.jpg' },
    ],
    files: {
      'qwen-image-2.1-cinematic-portrait-v2-final-rank32.safetensors': qwen(1500, 'long'),
      'samples/a.jpg': p.wide,
    },
  },
  {
    // picture only in the README, no widget, no card trigger: the picture comes from the README
    id: 'readme-pics/qwen-watercolor-wash',
    license: 'mit',
    likes: 77,
    downloads: 2200,
    readme:
      '# Watercolor wash\n![one](gallery/one.png)\n![two](gallery/two.png)\nTrigger words: `wcwash`, `soft edges`\n',
    files: {
      'qwen-watercolor-wash.safetensors': qwen(700, 'wc'),
      'gallery/one.png': p.tall,
      'gallery/two.png': await picture(5),
    },
  },
  {
    id: 'acme/qwen-no-pictures',
    license: 'apache-2.0',
    likes: 5,
    downloads: 90,
    instancePrompt: 'nopix',
    files: { 'qwen-no-pictures.safetensors': qwen(250, 'np') },
  },
];

/** `acme/qwen-gallery`: the eight pictures the light viewer is checked on. */
const GALLERY_REPO = 'acme/qwen-gallery';

/**
 * A card with eight pictures in every shape the viewer meets: a 2400 × 1600 PNG (tile 3: it needs the original to
 * reach 100 %), a 600 × 1800 JPEG (fits by height), five 1024 × 1024 ones in PNG, JPEG and WebP, and
 * `samples/broken.png`, whose bytes are no picture (a tile with the `lora` icon, a viewer that says so). The card's
 * widget names the first five, with their prompts, in the order the tiles show them; the rest come from the files.
 */
const galleryRepos = async (): Promise<FakeRepo[]> => {
  const flat = (format: 'png' | 'jpeg' | 'webp', size: [number, number], seed: number) =>
    makeSampleImage({ format, width: size[0], height: size[1], seed });
  const files: Record<string, Buffer> = {
    'qwen-gallery.safetensors': qwen(600, 'gallery'),
    'samples/square-1.png': await flat('png', [1024, 1024], 31),
    'samples/square-2.jpg': await flat('jpeg', [1024, 1024], 32),
    'samples/wide.png': await flat('png', [2400, 1600], 33),
    'samples/tall.jpg': await flat('jpeg', [600, 1800], 34),
    'samples/square-3.webp': await flat('webp', [1024, 1024], 35),
    'samples/square-4.png': await flat('png', [1024, 1024], 36),
    'samples/square-5.jpg': await flat('jpeg', [1024, 1024], 37),
    'samples/broken.png': Buffer.from('this is not a picture, whatever its name says'),
  };
  return [
    {
      id: GALLERY_REPO,
      license: 'apache-2.0',
      instancePrompt: 'gallerylook',
      likes: 88,
      downloads: 1500,
      widget: [
        { text: 'gallerylook, a square still life', output: 'samples/square-1.png' },
        { text: 'gallerylook, a harbour at dawn', output: 'samples/square-2.jpg' },
        { text: 'gallerylook, a wide mountain pass', output: 'samples/wide.png' },
        { text: 'gallerylook, a lighthouse, tall frame', output: 'samples/tall.jpg' },
        { text: 'gallerylook, a paper lantern', output: 'samples/square-3.webp' },
      ],
      files,
    },
  ];
};

/** Edit LoRAs, adult-tagged ones, a multi-file pack and the big one the loras scene holds open. */
const stateRepos = async (p: Pictures): Promise<FakeRepo[]> => [
  {
    id: 'acme/qwen-edit-colorize',
    pipelineTag: 'image-to-image',
    license: 'apache-2.0',
    likes: 210,
    downloads: 5100,
    widget: [{ text: 'colorize this photograph', output: 'examples/before-after.png' }],
    files: {
      'edit-colorize.safetensors': qwen(800, 'edit'),
      'examples/before-after.png': await picture(6, false, [768, 384]),
    },
  },
  {
    id: 'night-owl/spicy-boudoir-lighting',
    tags: ['lora', 'nsfw'],
    license: 'other',
    likes: 330,
    downloads: 9800,
    widget: [{ text: 'boudoir lighting, soft shadows', output: 'samples/bird.png' }],
    files: { 'spicy.safetensors': qwen(600, 'spicy'), 'samples/bird.png': p.bird },
  },
  {
    id: 'night-owl/after-hours-no-pictures',
    tags: ['lora', 'not-for-all-audiences'],
    likes: 41,
    downloads: 760,
    files: { 'after-hours.safetensors': qwen(500, 'ah') },
  },
  {
    // several files: three folders of the same name (the catalog tells them apart by folder) and an old
    // 2512-shaped one the studio must mark incompatible
    id: 'acme/multi-rank-pack',
    license: 'apache-2.0',
    instancePrompt: 'rankpack',
    likes: 160,
    downloads: 4200,
    widget: [{ text: 'rankpack, an interior with plants', output: 'preview.png' }],
    files: {
      'rank16/pytorch_lora_weights.safetensors': qwen(400, 'r16'),
      'rank32/pytorch_lora_weights.safetensors': qwen(800, 'r32'),
      'rank64/pytorch_lora_weights.safetensors': qwen(1600, 'r64'),
      'legacy/qwen-2512-version.safetensors': old2512(300),
      'preview.png': p.fox,
    },
  },
  {
    id: HELD_REPO,
    license: 'apache-2.0',
    likes: 20,
    downloads: 600,
    widget: [{ text: 'a very large LoRA', output: 'p.png' }],
    files: { [HELD_PATH]: qwen(6000, 'big'), 'p.png': p.tall },
  },
];

/** Hidden by design: nothing the studio can offer. */
const hiddenRepos = (): FakeRepo[] => [
  { id: 'acme/old-2512', files: { 'old.safetensors': old2512(200) } },
  { id: 'acme/krea-only', files: { 'krea.safetensors': safetensorsBytes(kreaHeader(), 'krea') } },
  { id: 'acme/no-weights', files: { 'notes.txt': Buffer.from('no weights here') } },
];

/** The token the world's fake Hugging Face accepts for its gated repos: stored in «Ключі джерел», it unlocks them. */
export const WORLD_HF_TOKEN = 'hf_world_token_0123456789';

/** The gated LoRA: listed with its download locked until the token is stored, then it downloads. */
const gatedRepos = (): FakeRepo[] => [
  {
    id: 'acme/gated-private-beta',
    gated: 'auto',
    license: 'other',
    likes: 12,
    downloads: 340,
    readme: '# Private beta\nA LoRA the author shares after a licence is accepted on the site.\n',
    files: { 'gated.safetensors': qwen(200, 'g') },
  },
];

/** The repos of the other catalogs that no base model lists (only their own catalog does): the gated ones beside the gated LoRA (a GGUF model, a cut-out model) and the stock cut-out repo the helper catalog reads with them. */
const otherCatalogRepos = (): FakeRepo[] => [gatedGgufRepo(), stockCutoutRepo(), gatedCutoutRepo()];

/** The hand-made repos: each one exists to show a state of the review. */
const featured = async (): Promise<FakeRepo[]> => {
  const pictures: Pictures = {
    fox: await picture(1, false, [512, 640]),
    bird: await picture(2, false, [640, 512]),
    wide: await picture(3, true, [768, 432]),
    tall: await picture(4, false, [432, 768]),
  };
  return [
    ...(await showcaseRepos(pictures)),
    ...(await galleryRepos()),
    ...(await stateRepos(pictures)),
    ...gatedRepos(),
    ...hiddenRepos(),
  ];
};

/** The stub model's repos (the params scene's «Знайти LoRA» runs on the stub). */
const stubRepos = async (): Promise<FakeRepo[]> => {
  const stub = (kilobytes: number) => safetensorsBytes(stubHeader(), kb(kilobytes));
  return [
    {
      id: 'acme/stub-style',
      instancePrompt: 'stubby',
      license: 'mit',
      likes: 9,
      downloads: 120,
      widget: [{ text: 'stubby, a test card', output: 's.png' }],
      files: { 'stub-style.safetensors': stub(150), 's.png': await picture(21) },
    },
    {
      id: 'acme/stub-pastel',
      readme: '# Pastel\nTrigger words: `pastel`, `chalk`, `soft light`, `dusty rose`, `matte`\n',
      likes: 4,
      downloads: 60,
      files: { 'stub-pastel.safetensors': stub(120) },
    },
    {
      id: 'acme/stub-no-words',
      likes: 1,
      downloads: 12,
      files: { 'stub-plain.safetensors': stub(90) },
    },
    {
      id: 'acme/stub-pack',
      license: 'apache-2.0',
      instancePrompt: 'stackpack',
      likes: 2,
      downloads: 30,
      files: { 'a/v1.safetensors': stub(80), 'b/v2.safetensors': stub(100) },
    },
  ];
};

/** Repos no base model lists, found only by a search for the name of a model that names no base (the made-up «Aurora Sketch»). */
const searchOnlyRepos = (): FakeRepo[] => {
  const stub = (kilobytes: number) => safetensorsBytes(stubHeader(), kb(kilobytes));
  return [
    {
      id: 'acme/aurora-sketch-ink',
      likes: 30,
      downloads: 400,
      files: { 'aurora-ink.safetensors': stub(110) },
    },
    {
      id: 'acme/aurora-sketch',
      likes: 3,
      downloads: 20,
      files: { 'aurora.safetensors': stub(100) },
    },
  ];
};

/** All repos and the lists that name them. */
export const worldRepos = async (): Promise<FakeHfOptions> => {
  const plain = await Promise.all(PLAIN.map((id, index) => plainRepo(index, id)));
  const hand = await featured();
  const stub = await stubRepos();
  const visibleQwen = [...hand, ...plain].map((repo) => repo.id);
  return {
    repos: [...hand, ...plain, ...stub, ...searchOnlyRepos(), ...otherCatalogRepos()],
    lists: { [QWEN_BASE]: visibleQwen, [STUB_BASE]: stub.map((repo) => repo.id) },
  };
};
