/** The Ukrainian words of `web/features/queue-actions`. */
export const queueActions = {
  /** A cancel or a clear that found nothing left to take off. */
  alreadyDone: 'Уже готово',
  /** «Очистити чергу» took the waiting jobs off. */
  queueCleared: 'Чергу очищено',
  clearFailed: 'Не вдалося очистити чергу',
  /** A call to the assistant could not be taken off the queue. */
  llmCancelFailed: 'Не вдалося зняти запит',
  pauseFailed: 'Не вдалося призупинити',
  resumeFailed: 'Не вдалося продовжити',
  /** A whole turn was cancelled. */
  turnCancelled: 'Хід знято',
  /** A single job was cancelled. */
  frameCancelled: 'Кадр знято',
  cancelFailed: 'Не вдалося зняти',
  /** The request's frames were lowered from its row's stepper (`frames` as «3 кадри»). */
  framesLowered: (frames: string): string => `Знято ${frames}`,
  /** More frames could not be added to a queued request. */
  moreFailed: 'Не вдалося додати кадри',
  /** A skip of the remaining steps failed for a reason the studio did not name. */
  skipFailed: 'Не вдалося пропустити кроки',
  /** Why the studio refused a skip, by its reason: the frame is not drawing, is between two passes, has no step done, or is on its last. */
  skipRefused: {
    notRunning: 'Кадр зараз не малюється',
    notSampling: 'Кроки зараз не йдуть',
    tooEarly: 'Ще не зроблено жодного кроку',
    lastStep: 'Іде останній крок',
  },
};
