import type { ProviderPrice } from '@onart/contracts';

/** How a service takes the size of a picture: one `size` from its list (`WxH`), or a `width` and a `height` within bounds. */
export type OpenAiImagesSize =
  | { readonly kind: 'list'; readonly values: readonly string[] }
  | {
      readonly kind: 'dimensions';
      readonly min: number;
      readonly max: number;
      readonly step: number;
    };

/**
 * One model of a service on the OpenAI images wire, as data: the service's own id of the model, how it takes a size, whether it edits with
 * references, the fields it is always sent with and the price the service publishes for it. The adapter makes the manifest from it.
 */
export interface OpenAiImagesRow {
  /** The service whose key and server run the model: a named service's id, or a protocol connection's. */
  readonly service: string;
  /** The service's name as a person reads it (a connection's host); absent for a named service, whose name is in the contract's table. */
  readonly serviceName?: string;
  /** The service's own id of the model (the request's `model`). */
  readonly model: string;
  /** The model's name as the service writes it. */
  readonly name: string;
  readonly size: OpenAiImagesSize;
  /** The most reference pictures an edit takes; absent: the model has no edit. */
  readonly edit?: number;
  /** Whether the model takes a seed. */
  readonly seed?: boolean;
  /** Fields every call of the model carries (the quality a price table holds for). */
  readonly fixed?: Readonly<Record<string, string>>;
  /** What the service publishes for a call; absent where it publishes none for the sizes the model draws. */
  readonly price?: ProviderPrice;
}

/** What each service asks of every call beyond the shape the wire shares: the `response_format` that brings the picture as base64. */
export const SERVICE_RESPONSE_FORMAT: Readonly<Record<string, string>> = {
  together: 'base64',
  recraft: 'b64_json',
};

const OPENAI_PRICES = 'https://developers.openai.com/api/docs/guides/image-generation';
const RECRAFT_PRICES = 'https://www.recraft.ai/docs/api-reference/pricing.md';
const TOGETHER_PRICES = 'https://www.together.ai/pricing';
const READ = '2026-12-03';

/** The three sizes OpenAI's images API takes (and quotes a price at for gpt-image-2, medium quality): the only sizes a general OpenAI-compatible service is asked for. */
export const OPENAI_SIZES = ['1024x1024', '1024x1536', '1536x1024'] as const;

/** The sizes the 1K models of Recraft take (its appendix). */
const RECRAFT_1K = [
  '1024x1024',
  '1536x768',
  '768x1536',
  '1280x832',
  '832x1280',
  '1216x896',
  '896x1216',
  '1152x896',
  '896x1152',
  '832x1344',
  '1280x896',
  '896x1280',
  '1344x768',
  '768x1344',
] as const;

/** The sizes the 2K (Pro) models of Recraft take that its appendix names. */
const RECRAFT_2K = ['2048x2048', '3072x1536', '1536x3072', '2688x1536', '1536x2688'] as const;

/** A price that holds for every size, per picture (Recraft bills per model). */
const perImage = (amount: number, source: string): ProviderPrice => ({
  amount,
  unit: 'image',
  currency: 'USD',
  read: READ,
  source,
});

/**
 * The rows of OpenAI, Together AI and Recraft. A model whose service publishes no price for the sizes it draws has none: OpenAI's
 * 2.6 models bill by token, Together's per-picture models quote a starting price at an unnamed size.
 */
export const OPENAI_IMAGES_ROWS: readonly OpenAiImagesRow[] = [
  {
    service: 'openai',
    model: 'gpt-image-2',
    name: 'GPT Image 2',
    size: { kind: 'list', values: OPENAI_SIZES },
    edit: 4,
    fixed: { quality: 'medium' },
    price: {
      amount: 0.041,
      unit: 'image',
      currency: 'USD',
      sizes: [
        { width: 1024, height: 1024, amount: 0.053 },
        { width: 1024, height: 1536, amount: 0.041 },
        { width: 1536, height: 1024, amount: 0.041 },
      ],
      read: READ,
      source: OPENAI_PRICES,
    },
  },
  {
    service: 'openai',
    model: 'gpt-image-2.6-sunburst',
    name: 'GPT Image 2.6 Sunburst',
    size: { kind: 'list', values: OPENAI_SIZES },
    edit: 4,
    fixed: { quality: 'medium' },
  },
  {
    service: 'openai',
    model: 'gpt-image-2.6-flare',
    name: 'GPT Image 2.6 Flare',
    size: { kind: 'list', values: OPENAI_SIZES },
    edit: 4,
    fixed: { quality: 'medium' },
  },
  {
    service: 'together',
    model: 'black-forest-labs/FLUX.1.1-pro',
    name: 'FLUX1.1 [pro]',
    size: { kind: 'dimensions', min: 256, max: 1440, step: 32 },
    seed: true,
    price: {
      amount: 0.04,
      unit: 'megapixel',
      currency: 'USD',
      read: READ,
      source: TOGETHER_PRICES,
    },
  },
  {
    service: 'together',
    model: 'black-forest-labs/FLUX.2-pro',
    name: 'FLUX.2 [pro]',
    size: { kind: 'dimensions', min: 256, max: 2048, step: 16 },
    seed: true,
  },
  {
    service: 'together',
    model: 'black-forest-labs/FLUX.2-dev',
    name: 'FLUX.2 [dev]',
    size: { kind: 'dimensions', min: 256, max: 2048, step: 16 },
    seed: true,
  },
  {
    service: 'recraft',
    model: 'recraftv4_1',
    name: 'Recraft V4.1',
    size: { kind: 'list', values: RECRAFT_1K },
    price: perImage(0.035, RECRAFT_PRICES),
  },
  {
    service: 'recraft',
    model: 'recraftv4_1_flash_v2',
    name: 'Recraft V4.1 Flash V2',
    size: { kind: 'list', values: RECRAFT_1K },
    price: perImage(0.007, RECRAFT_PRICES),
  },
  {
    service: 'recraft',
    model: 'recraftv4_1_pro',
    name: 'Recraft V4.1 Pro',
    size: { kind: 'list', values: RECRAFT_2K },
    price: perImage(0.21, RECRAFT_PRICES),
  },
  {
    service: 'recraft',
    model: 'recraftv4',
    name: 'Recraft V4',
    size: { kind: 'list', values: RECRAFT_1K },
    price: perImage(0.04, RECRAFT_PRICES),
  },
];
