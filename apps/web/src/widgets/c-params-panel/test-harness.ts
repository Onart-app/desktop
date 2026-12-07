import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { expect } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';

import { useFrameStore } from '../../entities/frame/index.ts';
import { provideProjectScope } from '../../entities/project/index.ts';
import { useDraftStore } from '../../features/compose/index.ts';
import { SETTINGS_ROUTE } from '../../features/settings-nav/index.ts';
import { createStudioQueries, provideStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { CToastHost, clearToasts } from '../../shared/ui/index.ts';
import CParamsPanel from './index.vue';

import type { StudioClient } from '../../shared/api/index.ts';
import type { Router } from 'vue-router';
import type { FrameId, ProjectId, QueueStatus, SystemStatus, ThreadId } from '@onart/contracts';
import type { DOMWrapper, VueWrapper } from '@vue/test-utils';
import { until } from '../../testing/until.ts';

const PROJECT = 'prj_0000000001' as ProjectId;
const THREAD = 'thr_0000000001' as ThreadId;

const mountedPanels: VueWrapper[] = [];

/** What `mountPanel` gives a test. */
export interface MountedPanel {
  wrapper: VueWrapper;
  /** The gallery's frame store: send intents through `store.emit`. */
  store: ReturnType<typeof useFrameStore>;
  /** The page's router: with `settings`, a press that opens the settings window shows in its query. */
  router: Router;
  /** The page's query cache: a test puts a `system.status` into it as an event would (`setQueue`). */
  queryClient: QueryClient;
  /** Puts a `queue.status` into the cached `system.status`, as the event stream does. */
  setQueue: (queue: QueueStatus) => void;
}

/** Mounts the parameters panel over `studio` inside a project scope (`projectId: null` is the liked view). It mounts no event stream: after a `settings.set` a test re-reads with `queryClient.invalidateQueries()`. */
export function mountPanel(
  studio: { client: StudioClient },
  options: {
    projectId?: ProjectId | null;
    anonymous?: boolean;
    detailsOpen?: boolean;
    /** The project a view with none of its own sends to (the last one on screen), with its name. */
    target?: { name: string };
    /** The router has the settings route, so the panel can open the settings window (`?settings=<section>`). */
    settings?: boolean;
  } = {},
): MountedPanel {
  const pinia = createPinia();
  setActivePinia(pinia);
  const store = useFrameStore();
  // «Кроки», «Сила промту» and «Сид» live under «Детальніше»: most tests need them, so it starts open unless a test asks for the fresh install's closed one
  useDraftStore().detailsOpen = options.detailsOpen ?? true;
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 60_000 } },
  });
  const orpc = createStudioQueries(studio.client);
  // the prompt helper row reads the route (`useSettingsNav`): a memory router keeps Vue from warning about a missing one
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/:rest(.*)*', component: { render: () => null } },
      ...(options.settings === true
        ? [{ name: SETTINGS_ROUTE, path: '/settings/:section?', component: { render: () => null } }]
        : []),
    ],
  });
  const projectId = options.projectId === undefined ? PROJECT : options.projectId;
  const host = defineComponent({
    setup() {
      provideProjectScope({
        project: ref(null),
        projectId: ref(projectId),
        threadId: ref(projectId === null ? null : THREAD),
        favorites: ref(projectId === null),
        anonymous: ref(options.anonymous === true),
        ...(options.target === undefined
          ? {}
          : { target: ref({ projectId: PROJECT, threadId: THREAD, name: options.target.name }) }),
      });
      return () => [h(CParamsPanel), h(CToastHost)];
    },
  });
  const wrapper = mount(host, {
    attachTo: document.body,
    global: {
      plugins: [
        pinia,
        // the prompt helper row reads the route (`useSettingsNav`): a memory router keeps Vue from warning about a missing one
        router,
        [VueQueryPlugin, { queryClient }],
        (app) => {
          provideStudioApi(app, { client: studio.client, orpc });
        },
      ],
    },
  });
  mountedPanels.push(wrapper);
  const setQueue = (queue: QueueStatus): void => {
    queryClient.setQueryData<SystemStatus>(
      orpc.system.status.key({ type: 'query' }),
      (status) => status && { ...status, queue },
    );
  };
  return { wrapper, store, router, queryClient, setQueue };
}

/** Removes what a test mounted and the toasts it raised. */
export function cleanUp(): void {
  for (const wrapper of mountedPanels.splice(0)) {
    wrapper.unmount();
  }
  clearToasts();
  document.body.replaceChildren();
}

/** The texts of the toasts on screen (the harness mounts the toast host beside the panel). */
export const toastTexts = (): string[] =>
  [...document.body.querySelectorAll('.c-toast__text')].map((one) => one.textContent);

/** Presses the undo of the newest toast. */
export function undoLastToast(): void {
  const undo = [...document.body.querySelectorAll<HTMLElement>('.c-toast__undo')].at(-1);
  if (undo === undefined) {
    throw new Error('the newest toast has no undo');
  }
  undo.click();
}

/** Presses the action named `label` on the newest toast (a toast that offers something other than undo). */
export function pressToastAction(label: string): void {
  const found = [...document.body.querySelectorAll<HTMLElement>('.c-toast__undo, .c-toast__action')]
    .reverse()
    .find((button) => button.textContent.trim() === label);
  if (found === undefined) {
    throw new Error(`no toast action «${label}»`);
  }
  found.click();
}

/** Waits until the panel has drawn its header (the models arrived and a profile is chosen). */
export async function ready(wrapper: VueWrapper): Promise<void> {
  await until(() => {
    const input = wrapper.find('.c-params-header__name');
    expect((input.element as HTMLInputElement | undefined)?.value).toBeTruthy();
  });
  await flushPromises();
}

/** The profile name input of the header. */
export const nameInput = (wrapper: VueWrapper): Omit<DOMWrapper<HTMLInputElement>, 'exists'> =>
  wrapper.get<HTMLInputElement>('.c-params-header__name');

/** The count's field: the number of the «Кількість» stepper. */
export function countField(wrapper: VueWrapper): Omit<DOMWrapper<HTMLInputElement>, 'exists'> {
  return wrapper.get<HTMLInputElement>(
    `.c-stepper input[aria-label="${w().web.widgets.cParamsPanel.count}"]`,
  );
}

/** The select cell with this label (`Модель`, `LoRA`, `Семплер`…). */
export function cellOf(wrapper: VueWrapper, label: string): DOMWrapper<HTMLElement> {
  const cell = wrapper
    .findAll<HTMLElement>('.c-cell-select')
    .find((one) => one.text().includes(label));
  if (cell === undefined) {
    throw new Error(`no cell ${label}`);
  }
  return cell;
}

/** Opens the LoRA menu: a press on the LoRA icon of the «LoRA» row. */
export const openLoraMenu = (wrapper: VueWrapper) =>
  wrapper.get('button[aria-label="LoRA"]').trigger('click');

/** The slider with this label. */
export const sliderOf = (
  wrapper: VueWrapper,
  label: string,
): Omit<DOMWrapper<HTMLElement>, 'exists'> =>
  wrapper.get<HTMLElement>(`[role="slider"][aria-label="${label}"]`);

/** Types `value` into the slider with this label: Enter opens its number, Enter commits it. */
export async function typeSide(wrapper: VueWrapper, label: string, value: string): Promise<void> {
  await sliderOf(wrapper, label).trigger('keydown', { key: 'Enter', code: 'Enter' });
  const input = wrapper.get<HTMLInputElement>(`input[aria-label^="${label}: "]`);
  await input.setValue(value);
  await input.trigger('keydown', { key: 'Enter', code: 'Enter' });
}

/** The rows of the menu that is open (menus draw into `document.body`). */
export const menuRows = (): HTMLElement[] => [
  ...document.body.querySelectorAll<HTMLElement>('.c-menu__item'),
];

/** Presses the open menu's row with this label. */
export async function pickRow(label: string): Promise<void> {
  const row = menuRows().find((one) => one.querySelector('.c-menu__label')?.textContent === label);
  if (row === undefined) {
    throw new Error(
      `no menu row ${label}: ${menuRows()
        .map((one) => one.textContent)
        .join(' | ')}`,
    );
  }
  row.click();
  await flushPromises();
}

/** Types into the prompt field. */
export const typePrompt = (wrapper: VueWrapper, text: string): Promise<void> =>
  wrapper.get('[data-prompt-field] textarea').setValue(text);

/** Sends Ctrl+Enter to the window, as a key press anywhere in the studio does. */
export function pressGenerate(): void {
  window.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', ctrlKey: true, bubbles: true }),
  );
}

/** Frame ids the tests use as the gallery's frames. */
export const [A, B, C, D] = [
  'frm_000000000a',
  'frm_000000000b',
  'frm_000000000c',
  'frm_000000000d',
] as [FrameId, FrameId, FrameId, FrameId];

/** Mounts the panel over `studio` (see `mountPanel` for `options`) and waits until it has drawn; the studio comes back with it. */
export async function mountReady<S extends { client: StudioClient }>(
  studio: S,
  options: Parameters<typeof mountPanel>[1] = {},
): Promise<MountedPanel & { studio: S }> {
  const panel = mountPanel(studio, options);
  await ready(panel.wrapper);
  return { ...panel, studio };
}

/** The prompt field's textarea (its head says «Що змінити» while the first reference is the base). */
export const promptField = (wrapper: VueWrapper): HTMLTextAreaElement =>
  wrapper.get<HTMLTextAreaElement>('[data-prompt-field] textarea').element;

/** The «Задум» textarea of the panel's foot. */
export const ideaField = (wrapper: VueWrapper): HTMLTextAreaElement =>
  wrapper.get<HTMLTextAreaElement>('.c-correction-row textarea').element;

/** The negative field's textarea; it exists while the negative is open. */
export const negativeField = (wrapper: VueWrapper): HTMLTextAreaElement =>
  wrapper.get<HTMLTextAreaElement>(
    `textarea[placeholder="${w().web.widgets.cParamsPanel.negativePlaceholder}"]`,
  ).element;

/** The names of the reference circles («Зобр. 1», «База»…). */
export const refLabels = (wrapper: VueWrapper): string[] =>
  wrapper
    .findAll('.c-refs-zone .c-ref-circles__circle')
    .map((one) => (one.attributes('aria-label') ?? '').split(': ')[0] ?? '');

/** Opens (or closes) the negative section. */
export const toggleNegative = (wrapper: VueWrapper) =>
  wrapper.findAll('.c-section-header')[0]?.trigger('click');

/**
 * A drag event of `type` with a fake `DataTransfer` that carries `files` from the disk (Explorer's HTML5 drag). Frames are
 * not dragged this way any more: the pointer carries them (`testing/carry.ts`).
 */
export const dragEvent = (type: string, carry: { files?: File[] } = {}): Event => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const files = carry.files ?? [];
  Object.defineProperty(event, 'dataTransfer', {
    value: {
      types: files.length > 0 ? ['Files'] : [],
      files,
      // the browser lists the files of a drag as `items` before the drop (the zone counts them to offer its two areas)
      items: files.map(() => ({ kind: 'file' })),
      dropEffect: 'none',
      getData: () => '',
    },
  });
  return event;
};

/** What the `frame.updated` event does to the cache (`app/event-cache.ts`): the frames' queries are read again, nothing else. */
export function frameUpdated(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({
    predicate: (query) => JSON.stringify(query.queryKey).includes('"frames"'),
  });
}

/**
 * Drags the circle drawn at `index` in the references zone `dx` px and lets go. happy-dom has no layout, so the circles are laid out where
 * `lefts` say (one per circle drawn, in the drawn order) and are 60 px wide.
 */
export async function dragCircleBy(
  wrapper: VueWrapper,
  index: number,
  dx: number,
  lefts: readonly number[],
): Promise<void> {
  const all = wrapper.findAll('.c-refs-zone [data-testid="ref-circle"]');
  for (const [at, circle] of all.entries()) {
    Object.defineProperty(circle.element, 'offsetLeft', {
      value: lefts[at] ?? 0,
      configurable: true,
    });
    Object.defineProperty(circle.element, 'offsetWidth', { value: 60, configurable: true });
  }
  all[index]?.element.dispatchEvent(
    new PointerEvent('pointerdown', { clientX: 300, pointerId: 1, button: 0, bubbles: true }),
  );
  window.dispatchEvent(new PointerEvent('pointermove', { clientX: 300 + dx, pointerId: 1 }));
  window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }));
  await flushPromises();
}

/** The remove badge of the circle drawn at `index` in the references zone. */
export const badgeOf = (wrapper: VueWrapper, index: number) =>
  wrapper.findAll('.c-refs-zone [data-testid="ref-circle-remove"]')[index];
