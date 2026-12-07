/**
 * How a prompt's live preview is made: `latent2rgb` is a fixed linear map of the latent, so it costs no model and no VRAM
 * (Qwen-Image 2.1 has its coefficients) and shows colours and large shapes; `taesd` runs a small decoder (a model file in
 * `vae_approx`, see `postprocess-models.ts`) and shows a sharp picture for about +0.7 s and 100 MB of VRAM a frame.
 */
export type PreviewMethod = 'latent2rgb' | 'taesd';

/**
 * The ComfyUI flags that make it send a live preview of every sampler step: the method a prompt does not name
 * itself (`latent2rgb`) and `--preview-size 1024`, the longest side the engine scales a preview to. The size is fixed
 * when the engine starts, while the method is chosen per prompt (`extra_data.preview_method`), so the setting that picks
 * it takes effect live; at a smaller size the small decoder's picture would be cut down with it. The supervisor passes the
 * flags as `extraArgs`; `launch.py` does not manage them. ComfyUI falls back to `latent2rgb` when the decoder file is missing.
 */
export const COMFY_PREVIEW_ARGS: readonly string[] = [
  '--preview-method',
  'latent2rgb',
  '--preview-size',
  '1024',
];
