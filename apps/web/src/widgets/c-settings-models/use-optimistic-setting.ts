import { reactive, watch } from 'vue';

/** What `useOptimisticSetting` needs from the setting it carries. */
interface OptimisticSettingOptions<V extends string> {
  /** The value the settings in the query cache hold for `key` (the setting's default when there is no entry). */
  held: (key: string) => V;
  /** The query's `dataUpdatedAt`, which the `settings.changed` event moves: the settings were read again. */
  stamp: () => number;
  /** What the settings hold, read so a watcher sees a change (the slice this setting lives in). */
  source: () => unknown;
}

/**
 * One optimistic setting of the «Моделі» section: the variant pick is one of
 * them. `set(key, value, send)` shows `value` at once (`pending`); `send` is the one `settings.set` and answers with the value
 * the studio holds, which replaces the pressed one (`saved`) and stays until the settings in the query cache are read again
 * (`stamp`, which the `settings.changed` event moves), so the control never flickers back between the answer and the event, and a
 * missed event leaves the value the studio holds, not the one pressed. A refused call drops the pressed value (the control
 * reverts). `set` answers how the press ended: `applied` (accepted), `refused`, or nothing (the value was held already, or a newer press of the
 * key took over: only the latest press of a key counts, the outcome of an earlier call that ends after it is ignored).
 */
export function useOptimisticSetting<V extends string>(options: OptimisticSettingOptions<V>) {
  const { held } = options;
  /** Pressed values not yet answered, by key. */
  const pending = reactive<Record<string, V>>({});
  /** Values the studio answered with, until the settings in the cache catch up, by key. */
  const saved = reactive<Record<string, V>>({});
  /** The latest press of each key; an outcome of an older one is ignored. */
  const latest: Record<string, number> = {};
  /** The value to show: the pressed one while it is on its way, the answered one until the settings catch up, else the setting. */
  const valueOf = (key: string): V => pending[key] ?? saved[key] ?? held(key);

  // the settings read again are newer than any answer of ours: what we kept is over (a pressed value ends when the
  // settings hold it; one still on its way stays)
  watch([options.source, options.stamp], () => {
    Object.keys(saved).forEach((key) => Reflect.deleteProperty(saved, key));
    for (const [key, value] of Object.entries(pending)) {
      if (held(key) === value) {
        Reflect.deleteProperty(pending, key);
      }
    }
  });

  async function set(
    key: string,
    value: V,
    send: () => Promise<V>,
  ): Promise<'applied' | 'refused' | undefined> {
    if (valueOf(key) === value) {
      return undefined;
    }
    const token = (latest[key] ?? 0) + 1;
    latest[key] = token;
    pending[key] = value;
    try {
      const answered = await send();
      if (latest[key] === token) {
        Reflect.deleteProperty(pending, key);
        saved[key] = answered;
        return 'applied';
      }
    } catch {
      if (latest[key] === token) {
        Reflect.deleteProperty(pending, key);
        return 'refused';
      }
    }
    return undefined;
  }

  return { valueOf, set };
}
