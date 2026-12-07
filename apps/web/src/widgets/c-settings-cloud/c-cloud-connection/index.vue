<script setup lang="ts">
import { computed } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import {
  CButton,
  CField,
  CIcon,
  CIconButton,
  CNoteLine,
  CPageGroup,
  CPageRow,
  CSearchField,
  CSecretField,
  CServerPage,
  CSettingRow,
} from '../../../shared/ui/index.ts';
import { useConnectionPage } from '../use-cloud-connections.ts';

/**
 * `<c-cloud-connection :id="…" @back />` — a stored connection of a protocol as its own page (drilled into from the «Моделі зображень» block, with
 * ← «Назад» and Esc): **Адреса** (a fact: the address never changes, another address is another connection), **Ключ API** (write-only: the
 * field is empty, its placeholder says «задано»; a typed key is checked by the studio first and replaces the stored one on leaving the field or
 * Enter; a key the service refused reads «Ключ не підійшов»), the service's models as check rows — read when the page opens, a press picks or
 * drops the model at once as ONE `settings.set` (what is picked stands in the «Модель» menu under the connection's host) — with a search above
 * more than eight, eight rows and «Ще N», then the name field «Немає в списку? Впишіть назву» with «Додати», and «Видалити підключення» at the
 * end. A service with no list answers 404: the page then holds only the name field for its models. The state lives in
 * `use-cloud-connections.ts`. Test ids: `connection-detail-title`, `connection-address`, `connection-key`, `connection-key-refused`,
 * `connection-model-<name>`, `connection-more`, `connection-search`, `connection-name`, `connection-add`, `connection-remove`.
 */
const props = defineProps<{ id: string }>();
const emit = defineEmits<{ back: [] }>();

const t = () => w().web.widgets.cSettingsCloud;
const page = useConnectionPage(props.id, () => {
  emit('back');
});
const { connection, state, view, keyField } = page;

/** The words of a refusal that kept the list from being read. */
const problem = computed(() => {
  switch (state.value) {
    case 'auth':
      return t().keyRefused;
    case 'unreachable':
      return t().serviceUnreachable;
    case 'timeout':
      return t().serviceTimeout;
    case 'redirected':
      return t().serviceRedirects;
    case 'failed':
      return t().modelsNotRead;
    default:
      return undefined;
  }
});
</script>

<template>
  <c-server-page
    v-if="connection !== undefined"
    test-prefix="connection"
    :title="connection.host"
    data-testid="cloud-connection"
    @back="emit('back')"
  >
    <c-page-row :cells="1">
      <c-setting-row
        :title="t().address"
        :value="connection.address"
        data-testid="connection-address"
      />
    </c-page-row>
    <c-page-row :cells="1">
      <c-secret-field
        v-model="keyField.draft.value"
        v-model:revealed="keyField.shown.value"
        :label="t().apiKey"
        :placeholder="t().keySet"
        :stored="false"
        :forget-label="t().forgetKey"
        :show-label="w().web.widgets.cSettingsSources.showKey"
        :hide-label="w().web.widgets.cSettingsSources.hideKey"
        test-id="connection-key"
        @input="keyField.edit"
        @focusout="keyField.onFocusOut"
        @keydown="keyField.onKeydown"
      >
        <template #facts>
          <span
            v-if="keyField.refused.value"
            class="c-cloud-connection__refused"
            role="alert"
            data-testid="connection-key-refused"
            >{{ t().keyRefused }}</span
          >
        </template>
      </c-secret-field>
    </c-page-row>
    <c-page-group v-if="state !== 'none'" :title="t().models">
      <c-page-row v-if="state === 'loading'" :cells="1">
        <c-note-line role="status" data-testid="connection-asking">{{
          t().modelsAsked
        }}</c-note-line>
      </c-page-row>
      <c-page-row v-else-if="problem !== undefined" :cells="1">
        <c-note-line strong role="alert" data-testid="connection-problem">{{
          problem
        }}</c-note-line>
      </c-page-row>
      <c-page-row v-if="view.search" :cells="1">
        <c-search-field
          v-model:search="page.query.value"
          :placeholder="t().searchModels"
          testid="connection-search"
        />
      </c-page-row>
      <c-page-row v-if="view.rows.length > 0">
        <ul class="c-cloud-connection__models">
          <li v-for="row in view.rows" :key="row.name">
            <button
              type="button"
              class="c-cloud-connection__model"
              role="menuitemcheckbox"
              :aria-checked="row.picked"
              :data-testid="`connection-model-${row.name}`"
              @click="() => void page.pick(row.name)"
            >
              <span class="c-cloud-connection__check">
                <c-icon v-if="row.picked" name="check" />
              </span>
              <span class="c-cloud-connection__name">{{ row.name }}</span>
            </button>
          </li>
        </ul>
        <button
          v-if="view.hidden > 0"
          type="button"
          class="c-cloud-connection__more"
          data-testid="connection-more"
          @click="page.expanded.value = true"
        >
          {{ t().moreModels(view.hidden) }}
        </button>
      </c-page-row>
    </c-page-group>
    <c-page-row :cells="1">
      <c-field
        v-model="page.typed.value"
        cell
        :label="state === 'none' ? t().modelName : t().modelNameAbsent"
        :placeholder="t().modelNameExample"
        data-testid="connection-name"
        @keydown.enter="() => void page.add()"
      >
        <template #trailing>
          <c-icon-button
            icon="add"
            :label="t().addModel"
            data-testid="connection-add"
            @click="() => void page.add()"
          />
        </template>
      </c-field>
    </c-page-row>
    <c-page-row>
      <c-button
        danger
        compact
        class="c-cloud-connection__remove"
        data-testid="connection-remove"
        @click="() => void page.remove()"
        >{{ t().removeConnection }}</c-button
      >
    </c-page-row>
  </c-server-page>
</template>

<style lang="sass" scoped>
// the models as check rows: [the check's slot | the name], 32 px rows (44 on a touch screen), the page's insets are the row's own
.c-cloud-connection__models
  display: flex
  flex-direction: column
  list-style: none
  margin: 0
  padding: 0

.c-cloud-connection__model
  display: grid
  grid-template-columns: size(icon) minmax(0, 1fr)
  align-items: center
  column-gap: space(3)
  width: 100%
  min-height: size(menu-row)
  text-align: left
  +text(value)
  +can-hover
    &:hover
      background: var(--row-hover)

.c-cloud-connection__check
  display: inline-flex
  align-items: center
  justify-content: center
  width: size(icon)
  height: size(icon)

.c-cloud-connection__name
  min-width: 0
  +truncate

// «Ще N»: a text action at the end of the list, in the label's tone
.c-cloud-connection__more
  display: block
  min-height: size(menu-row)
  +text(label)
  +can-hover
    &:hover
      +tone(1)

// a refused key on the field's label line, the refusal's own tone
.c-cloud-connection__refused
  +cell-facts(true)
</style>
