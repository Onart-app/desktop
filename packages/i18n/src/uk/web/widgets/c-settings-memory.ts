import { common } from '../../common.ts';
import { workspace } from '../entities/workspace.ts';

/** The Ukrainian words of `web/widgets/c-settings-memory`. */
export const cSettingsMemory = {
  /** What each auto-load switch is called and which models it means, by type. */
  autoTitle: {
    diffusion: 'Автозавантаження моделі зображень',
    llm: 'Автозавантаження асистента',
    aux: 'Автозавантаження додаткових моделей',
  },
  autoDescription: {
    diffusion: 'Модель, що малює кадр',
    // The assistant (its mark is the sparkle ✦ in the UI) and the model that writes a prompt from an image.
    llm: 'Асистент ✦ і промт із зображення',
    aux: 'Кодувальники тексту, VAE, збільшення, вирізка фону',
  },
  /** The two idle cells and the last step of their sliders. */
  idle: {
    // Slider label: after this much idle time a model moves from VRAM to RAM.
    toRam: 'У RAM після простою',
    // Slider label: after this much idle time a model is unloaded from memory.
    out: 'Вивантажити після простою',
  },
  never: common.never,
  neverInAct: 'ніколи',
  /** The ceilings' sliders. */
  caps: {
    // Slider label: the RAM the studio may take (a ceiling; the rest stays for other programs).
    ram: 'Виділена RAM',
    vram: 'Виділена VRAM',
  },
  /** A change recorded in the journal: the setting's name and its value. */
  actValue: (name: string, value: string): string => `${name}: ${value}`,
  notSaved: workspace.look.notSaved,
  /** The places' row. */
  whereToLoad: 'Де завантажувати',
  layers: 'Шарів у відеокарті',
  /** The slider's unit after the number (`count` the model's layers). */
  layersUnit: (count: number): string => ` з ${String(count)}`,
  /** The read-only fact: how many layers are on the card of how many. */
  layersFact: (set: number, count: number): string => `${String(set)} з ${String(count)}`,
  /** The journal's line of a change of the layers or of a place. */
  layersAct: (count: number): string => `Шарів у відеокарті: ${String(count)}`,
  placeAct: (word: string): string => `Місце: ${word}`,
  /** What a text encoder's places mean, said by what computes. */
  encoder: {
    auto: 'відеокарта рахує, місце вирішує студія',
    vram: 'відеокарта рахує',
    ram: 'відеокарта рахує, чекає в RAM',
    cpu: 'процесор рахує',
  },
  /** A chip's tooltip: the part's name and where it will load. */
  tip: {
    partial: (name: string): string =>
      `${name} | Частково: частина шарів у відеокарті, решта в RAM`,
    auto: (name: string): string => `${name} | Авто: у VRAM, коли є місце, інакше в RAM`,
    loadsInto: (name: string, place: string): string => `${name} | завантажиться у ${place}`,
  },
};
