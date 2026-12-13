import type { cSettingsMemory as ukSibling } from '../../../uk/web/widgets/c-settings-memory.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/widgets/c-settings-memory`. */
export const cSettingsMemory = {
  autoTitle: {
    diffusion: 'Auto-load the image model',
    llm: 'Auto-load the assistant',
    aux: 'Auto-load extra models',
  },
  autoDescription: {
    diffusion: 'The model that draws the frame',
    llm: 'The assistant ✦ and writing a prompt from an image',
    aux: 'Text encoders, VAE, upscaling, background cut-out',
  },
  idle: {
    toRam: 'Move to RAM when idle for',
    out: 'Unload when idle for',
  },
  never: 'Never',
  neverInAct: 'never',
  caps: {
    ram: 'Reserved RAM',
    vram: 'Reserved VRAM',
  },
  actValue: (name: string, value: string): string => `${name}: ${value}`,
  notSaved: 'Not saved: try again',
  whereToLoad: 'Where to load',
  layers: 'Layers on the graphics card',
  layersUnit: (count: number): string => ` of ${String(count)}`,
  layersFact: (set: number, count: number): string => `${String(set)} of ${String(count)}`,
  layersAct: (count: number): string => `Layers on the graphics card: ${String(count)}`,
  placeAct: (word: string): string => `Place: ${word}`,
  encoder: {
    auto: 'the graphics card computes, the studio picks the place',
    vram: 'the graphics card computes',
    ram: 'the graphics card computes, waits in RAM',
    cpu: 'the processor computes',
  },
  tip: {
    partial: (name: string): string =>
      `${name} | Partial: some layers on the graphics card, the rest in RAM`,
    auto: (name: string): string => `${name} | Auto: in VRAM when there is room, else in RAM`,
    loadsInto: (name: string, place: string): string => `${name} | will load into ${place}`,
  },
} satisfies Words<typeof ukSibling>;
