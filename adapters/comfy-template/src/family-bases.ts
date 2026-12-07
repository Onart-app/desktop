/**
 * The Hugging Face repos whose LoRAs a model family takes, where the search by the family's name (`baseModelsOf`) gives a wrong
 * answer or none, by the family name the templates index uses (or a template's name, for one template of a family).
 * Each repo listed has LoRAs against it as of 2026-11. An empty list says the family has no base to name, so its LoRAs
 * come from the folder only. It only corrects; a family absent from it is searched for.
 */
export const FAMILY_BASES: Readonly<Record<string, readonly string[]>> = {
  'FLUX.1': ['black-forest-labs/FLUX.1-dev', 'black-forest-labs/FLUX.1-schnell'],
  // the pinned index behind the seeds names these two by no family
  flux_dev_full_text_to_image: ['black-forest-labs/FLUX.1-dev', 'black-forest-labs/FLUX.1-schnell'],
  flux_schnell: ['black-forest-labs/FLUX.1-dev', 'black-forest-labs/FLUX.1-schnell'],
  'FLUX.1 Krea': ['black-forest-labs/FLUX.1-Krea-dev'],
  'FLUX.2 Klein': [
    'black-forest-labs/FLUX.2-klein-base-4B',
    'black-forest-labs/FLUX.2-klein-base-9B',
    'black-forest-labs/FLUX.2-klein-4B',
    'black-forest-labs/FLUX.2-klein-9B',
  ],
  HiDream: ['HiDream-ai/HiDream-I1-Full', 'HiDream-ai/HiDream-I1-Dev'],
  OmniGen: ['OmniGen2/OmniGen2'],
  image_netayume_lumina_t2i: [],
  'SD3.5': ['stabilityai/stable-diffusion-3.5-large', 'stabilityai/stable-diffusion-3.5-medium'],
  SDXL: ['stabilityai/stable-diffusion-xl-base-1.0'],
  sdxlturbo_example: ['stabilityai/sdxl-turbo'],
  Chroma: ['lodestones/Chroma1-HD', 'lodestones/Chroma1-Base', 'lodestones/Chroma'],
  'Krea 2': ['krea/Krea-2-Raw'],
  'MOSS-Image': [],
  PixelDiT: ['nvidia/PixelDiT-1300M-1024px'],
  NewBie: ['NewBie-AI/NewBie-image-Exp0.1'],
};
