import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { makeQueueScene } from '../testing/queue-scene.ts';
import { click, need } from './gallery-harness.ts';
import { installMemoryHooks, openScene } from './memory-harness.ts';
import { popoverOf, triggerOf } from './queue-harness.ts';
import { until } from '../testing/until.ts';

installMemoryHooks();

describe('the queue row’s «чекає модель» link', () => {
  it('closes the queue popover and opens the memory window', async () => {
    const scene = makeQueueScene();
    const { turn } = scene.queue.addTurn({
      projectId: scene.project,
      prompt: 'a cat',
      states: ['waiting_model'],
    });
    // the word rides the meta of a row whose turn is in the queue's spell
    scene.queue.setQueue({
      turns: [{ turnId: turn.id, total: 1, done: 0, failed: 0, cancelled: 0 }],
    });
    const { root } = await openScene(scene);

    click(triggerOf(root));
    await until(() => {
      expect(popoverOf()).not.toBeNull();
    });
    const link = need(document.body, '[data-testid="queue-memory-link"]');
    expect(link.textContent.trim()).toBe(w().web.entities.frame.job.state.waitingModel);
    click(link);

    await until(() => {
      expect(document.body.querySelector('[data-testid="memory-popover"]')).not.toBeNull();
    });
    expect(popoverOf()).toBeNull();
  });
});
