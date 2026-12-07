/** The facts beside the access switch and the port field wherever they are drawn: why the studio closed the access by itself, and a setting the launch fixed. */
export const lanWords = {
  /** The studio closed the access on a network it had not been used on. */
  newNetwork: (network: string): string => `Нова мережа «${network}»`,
  /** …or on one the studio could not read, so it counts as new. */
  unreadNetwork: 'Мережу не вдалося визначити',
  /** The https door could not open (no other device is served): another program holds its port… */
  httpsBusy: (port: number): string => `Порт ${String(port)} зайнятий`,
  /** …or its certificate could not be made. */
  httpsFailed: 'Сертифікат не створено',
  /** A `--port` process does not take the setting. */
  pinned: 'Задано під час запуску',
};
