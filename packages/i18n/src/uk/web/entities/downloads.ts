import { common } from '../../common.ts';

/** The Ukrainian words of `web/entities/downloads`. */
export const downloads = {
  /** The toast of a stop, with «Скасувати» beside it. */
  stopped: 'Завантаження зупинено',
  /** The head over the `.part` files of stopped downloads. */
  leftovers: 'Не завершено',
  /** A leftover's button: the download goes on from the bytes already on disk. */
  resume: common.resume,
  /** The toast when a failure could not be dismissed. */
  dismissFailed: 'Не вдалося прибрати',
  /** The name of the row of the new version's installer (`product` is the product's name, `version` as «0.8.5»). */
  updateInstaller: (args: { product: string; version: string }): string =>
    `Оновлення ${args.product} ${args.version}`,
  /** The name of the row of the running version's installer, kept for the way back. */
  keptInstaller: 'Інсталятор поточної версії',
  /** The name of the row of ComfyUI's archive. */
  engineComfy: 'Рушій ComfyUI',
  /** The name of the row of a node pack's archive (`name` as the pack's own name). */
  engineNodes: (name: string): string => `Вузли ${name}`,
  /** The name of the row of llama.cpp's zip. */
  llamaBuild: 'llama.cpp',
  /** The name of the row of llama.cpp's second zip, the CUDA runtime. */
  llamaCuda: 'CUDA runtime',
  /** The name of the row of the engine's Python (`version` as «3.12»). */
  enginePython: (version: string): string => `Python ${version}`,
  /** The name of the one row of all the packages of the engine's build (`build` as the build's own id, «cu130»). */
  enginePackages: (build: string): string => `Пакети рушія (${build})`,
};
