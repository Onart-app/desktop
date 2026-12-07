/** A promise that resolves after `ms` milliseconds (the clock tests fake). */
export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
