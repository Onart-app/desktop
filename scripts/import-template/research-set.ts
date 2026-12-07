/**
 * The 38 text-to-image templates of the research table, by template name: the set
 * `survey` counts against («17 bound of 38»). The index holds more text-to-image templates (newer, hybrid or LoRA-driven ones the
 * research left out); they are not in this set and `survey` lists them apart.
 */
export const RESEARCH_SET: readonly string[] = [
  'image_z_image_turbo',
  'image_z_image_turbo_int8',
  'image_flux2_text_to_image',
  'image_flux2_text_to_image_9b',
  'image_flux2_klein_text_to_image',
  'image_anima_base_v1',
  'image_anima_preview',
  'image_sdxl_simple',
  'image_qwen_Image_2512',
  'flux1_krea_dev',
  'flux_dev_full_text_to_image',
  'flux_dev_checkpoint_example',
  'image_netayume_lumina_t2i',
  'image_qwen_image_2512_with_2steps_lora',
  'template_qwen_image_illustration_lora',
  'image_qwen_image',
  'sd3.5_simple_example',
  'sdxl_simple_example',
  'sdxlturbo_example',
  'sdxl_refiner_prompt_example',
  'hidream_i1_dev',
  'image_newbieimage_exp0_1-t2i',
  'flux_schnell_full_text_to_image',
  'image_chroma_text_to_image',
  'flux_schnell',
  'image_lens_t2i',
  'image_lens_turbo_t2i',
  'image_boogu_image_0_1_turbo_t2i',
  'image_kandinsky5_t2i',
  'hidream_i1_full',
  'image_omnigen2_t2i',
  'Image_capybara_v0_1_text_to_image',
  'image_chroma1_radiance_text_to_image',
  'image_pixeldit_t2i',
  'image_longcat_text_to_image',
  'template_qwen_Image_2512_360_lora',
  'hidream_i1_fast',
  'image_ovis_text_to_image',
];

/** One row of the research table: the defaults read by hand from the template (steps / cfg / sampler / scheduler / native size). */
export interface DefaultsRow {
  readonly steps: number;
  readonly cfg: number;
  readonly sampler: string;
  /** Absent for a sigma schedule with no scheduler name (`SDTurboScheduler`). */
  readonly scheduler?: string;
  readonly width: number;
  readonly height: number;
}

const row = (
  [steps, cfg, sampler, scheduler]: [number, number, string, string | undefined],
  side: number | [number, number],
): DefaultsRow => {
  const [width, height] = typeof side === 'number' ? [side, side] : side;
  return { steps, cfg, sampler, ...(scheduler === undefined ? {} : { scheduler }), width, height };
};

/**
 * The hand-read defaults of the 17 templates that bind in wave 1: the importer's proposal must equal the row of
 * its template. `cfg` is the guidance the template uses (`CFGGuider.cfg`, `DualCFGGuider.cfg_conds`, `SamplerCustom.cfg`, `KSampler.cfg`).
 */
export const DEFAULTS_TABLE: Readonly<Record<string, DefaultsRow>> = {
  image_z_image_turbo: row([8, 1, 'res_multistep', 'simple'], 1024),
  image_z_image_turbo_int8: row([8, 1, 'res_multistep', 'simple'], 1024),
  image_anima_preview: row([30, 4, 'er_sde', 'simple'], 1024),
  image_sdxl_simple: row([25, 7, 'dpmpp_2m', 'karras'], 1024),
  flux1_krea_dev: row([20, 1, 'euler', 'simple'], 1024),
  flux_dev_full_text_to_image: row([20, 1, 'euler', 'simple'], 1024),
  flux_dev_checkpoint_example: row([20, 1, 'euler', 'simple'], 1024),
  'sd3.5_simple_example': row([20, 4.01, 'euler', 'sgm_uniform'], 1024),
  sdxlturbo_example: row([1, 1, 'euler_ancestral', undefined], 512),
  hidream_i1_dev: row([28, 1, 'lcm', 'normal'], 1024),
  flux_schnell: row([4, 1, 'euler', 'simple'], 1024),
  image_kandinsky5_t2i: row([50, 3.5, 'euler', 'simple'], 1024),
  hidream_i1_full: row([50, 5, 'uni_pc', 'simple'], 1024),
  image_omnigen2_t2i: row([20, 5, 'euler', 'simple'], 1024),
  Image_capybara_v0_1_text_to_image: row([20, 6, 'euler', 'simple'], 1280),
  hidream_i1_fast: row([16, 1, 'lcm', 'normal'], 1024),
  image_ovis_text_to_image: row([20, 5, 'euler', 'simple'], 1024),
};

/** The same reading for the templates adopted after the research (a model first built by hand): the template's own proposal. */
const ADOPTED_DEFAULTS: Readonly<Record<string, DefaultsRow>> = {
  image_qwen_image_2_1_t2i: row([25, 1, 'euler', 'simple'], 1024),
  image_qwen_image_2_1_turbo_t2i: row([8, 1, 'euler', undefined], 1024),
};

/** The hand-read defaults of a template: the research's row, else the row of an adopted one. */
export const defaultsRowOf = (name: string): DefaultsRow | undefined =>
  DEFAULTS_TABLE[name] ?? ADOPTED_DEFAULTS[name];
