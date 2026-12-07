/**
 * The ComfyUI flag that keeps its classic model loading: `--disable-dynamic-vram` switches DynamicVRAM
 * (comfy-aimdo) off. With it on, a load only stages a virtual bar and the weights are read at the first frame, so a part
 * measures 0 MB in VRAM and 0 MB in RAM after `OnartLoad`, an offload drops the weights back to the file, and the engine's
 * VRAM sits outside `torch.cuda.memory_reserved`. The classic manager does what the studio asks: a load to VRAM puts the
 * weights there (the rest stays in RAM when VRAM is short), an offload moves them to RAM, `loaded_size` is exact, and a job
 * moves other models' weights out of VRAM by itself, least recently used first. The supervisor passes it as `extraArgs`
 * beside {@link COMFY_PREVIEW_ARGS}; `launch.py` does not manage it. ComfyUI v0.44.2 already logs that the flag "will be removed
 * soon"; once an engine drops it, every start dies in its argument parser, so a bump of the pin checks `comfy/cli_args.py` for it.
 */
export const COMFY_CLASSIC_LOADING_ARGS: readonly string[] = ['--disable-dynamic-vram'];
