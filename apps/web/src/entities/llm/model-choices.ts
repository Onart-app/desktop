/**
 * The ids the «Модель» menu of «Інший сервер» offers: the ids the last check listed, and in front of them the stored model when
 * the server no longer lists it, so the cell keeps the value it shows (a model the user set, or one the server dropped). `stored` undefined
 * is no model set; the order of the listed ids is the server's.
 */
export function modelChoices(
  stored: string | undefined,
  listed: readonly string[],
): readonly string[] {
  return stored !== undefined && !listed.includes(stored) ? [stored, ...listed] : listed;
}

/**
 * The model a check settles by itself: when the server lists exactly one model and it is not the stored one, that model is
 * chosen (the page of «Інший сервер» has no «Модель» cell; the panel's «Асистент» menu picks among several). Null when the server lists
 * none or several, or the stored model already is the one.
 */
export function soleModel(stored: string | undefined, listed: readonly string[]): string | null {
  const [only] = listed;
  return listed.length === 1 && only !== undefined && only !== stored ? only : null;
}
