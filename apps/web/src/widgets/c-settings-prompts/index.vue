<script setup lang="ts">
import { PROMPT_PROFILE_NAME_MAX, PROMPT_TEXT_MAX } from '@onart/contracts';
import { computed, ref } from 'vue';

import { isEnter } from '../../shared/lib/index.ts';
import {
  CButton,
  CCellSelect,
  CConfirm,
  CField,
  CMenu,
  CSegmented,
  CSettingsGate,
  CSwitchRow,
  CTopBlock,
} from '../../shared/ui/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { placeEntries, placeOptions } from './prompts-view.ts';
import { usePrompts } from './use-prompts.ts';

import type { PromptPlace } from '../../entities/settings/index.ts';

/**
 * The «Промти» section of the settings: where a prompt reaches a model and the text that does it, as a short page. The top block holds the profile
 * (`c-cell-select`: its profiles, then «Новий профіль», «Перейменувати», «Дублювати», «Видалити») with who uses it (the first three names, the rest
 * counted) and «Простори», a checklist of every workspace and the anonymous session that moves one to this profile with a tick. Under it one row
 * of six modes (a select on the phone): the assistant's «Новий промт», «Правка» and «Опис кадру», then the area kinds «Видалити», «Виправити» and
 * «Деталізувати»; one sentence that says what the text does there; the switch row (the assistant sees the request's pictures, or in an area kind
 * «Промт пише асистент», which with the switch off shows the ready text the model gets instead); one field of eight lines that scrolls inside
 * itself, on no fill; and the foot line («Студія сама додає лише технічне…» for an assistant text) with «Скинути до типового» while the text is a
 * departure of the profile. The three area kinds keep the brush colour dot. An edit commits when focus leaves the
 * field (one `settings.set`, a row of the history) and applies at the next call; Esc takes an unsent edit back. Every act is one `settings.set` with its
 * way back; «Видалити» asks first, and its toast brings the profile and its workspaces back. The form follows the host (`settings.set` is PC-only): another
 * device reads the texts and picks the profile and the mode, with no acts, no switches and the field read-only. Test ids: `settings-prompts`,
 * `prompts-profile`, `prompts-users`, `prompts-workspaces`, `prompts-modes`, `prompts-says`, `prompts-route`, `prompts-pictures`, `prompts-text`,
 * `prompts-reset`, `prompts-rename`.
 */
const t = () => w().web.widgets.cSettingsPrompts;
const prompts = usePrompts();
const usersOpen = ref(false);
const usersAnchor = ref<HTMLElement | null>(null);
const placeValue = computed<string>({
  get: () => prompts.pick.place,
  set: (value) => {
    prompts.pick.place = value as PromptPlace;
  },
});

function onRenameKey(event: KeyboardEvent): void {
  if (isEnter(event) && event.target instanceof HTMLInputElement) {
    event.preventDefault();
    event.stopPropagation();
    void prompts.submitRename();
  }
}
</script>

<template>
  <c-settings-gate
    :pending="prompts.texts.isPending.value || prompts.settings.isPending.value"
    :failed="prompts.texts.isError.value"
  >
    <div class="c-settings-prompts" data-testid="settings-prompts">
      <c-top-block class="c-settings-prompts__block">
        <div class="c-settings-prompts__top">
          <div class="c-settings-prompts__main">
            <span class="c-settings-prompts__title">{{ t().title }}</span>
            <span class="c-settings-prompts__users" data-testid="prompts-users">{{
              prompts.line.value
            }}</span>
          </div>
          <div class="c-settings-prompts__acts">
            <span v-if="prompts.onPc.value" ref="usersAnchor" class="c-settings-prompts__anchor">
              <c-button
                quiet
                compact
                data-testid="prompts-workspaces"
                aria-haspopup="menu"
                :aria-expanded="usersOpen"
                @click="usersOpen = !usersOpen"
              >
                {{ t().workspaces }}
              </c-button>
              <c-menu
                v-model:open="usersOpen"
                v-model="prompts.moveModel.value"
                mode="multi"
                align="end"
                :anchor="usersAnchor"
                :entries="prompts.workspaceRows.value"
              />
            </span>
            <c-cell-select
              v-model="prompts.profileValue.value"
              inline
              align="end"
              :label="t().title"
              :entries="prompts.profileRows.value"
              data-testid="prompts-profile"
              @action="prompts.onAct"
            />
          </div>
        </div>
      </c-top-block>

      <div class="c-settings-prompts__page">
        <div class="c-settings-prompts__pick">
          <c-segmented
            v-model="prompts.pick.place"
            class="c-settings-prompts__modes"
            :label="t().modes.label"
            :options="placeOptions()"
            data-testid="prompts-modes"
          />
          <c-cell-select
            v-model="placeValue"
            inline
            class="c-settings-prompts__select"
            :label="t().modes.label"
            :entries="placeEntries()"
            data-testid="prompts-modes-select"
          />
        </div>

        <div class="c-settings-prompts__group">
          <p class="c-settings-prompts__says" data-testid="prompts-says">
            {{ prompts.sentence.value }}
          </p>
          <c-switch-row
            v-if="prompts.kind.value !== undefined"
            :title="t().route.title"
            :description="t().route.description"
            :value="prompts.onPc.value ? undefined : w().common.onOffWord(prompts.routeOn.value)"
            :model-value="prompts.routeOn.value"
            test-id="prompts-route"
            @update:model-value="(value) => void prompts.pickRoute(value)"
          />
          <c-switch-row
            v-else-if="prompts.pictureKey.value !== undefined"
            :title="t().pictures.title"
            :description="t().pictures.description"
            :value="prompts.onPc.value ? undefined : w().common.onOffWord(prompts.picturesOn.value)"
            :model-value="prompts.picturesOn.value"
            test-id="prompts-pictures"
            @update:model-value="(value) => void prompts.pickPictures(value)"
          />
        </div>

        <div class="c-settings-prompts__field" @keydown.esc="prompts.onEscape">
          <c-field
            v-model="prompts.draft.value"
            multiline
            fill
            :rows="8"
            :clearable="false"
            :readonly="!prompts.onPc.value"
            :maxlength="PROMPT_TEXT_MAX"
            :placeholder="t().text"
            data-testid="prompts-text"
            @focusout="prompts.onFocusOut"
          />
        </div>

        <div class="c-settings-prompts__foot">
          <p
            v-if="prompts.kind.value === undefined || prompts.routeOn.value"
            class="c-settings-prompts__added"
            data-testid="prompts-added"
          >
            {{ t().added }}
          </p>
          <c-button
            v-if="prompts.canReset.value"
            compact
            quiet
            data-testid="prompts-reset"
            @click="() => void prompts.resetNow()"
          >
            {{ t().reset }}
          </c-button>
        </div>
      </div>
    </div>
  </c-settings-gate>

  <c-confirm
    v-model:open="prompts.rename.open"
    :title="t().acts.rename"
    :confirm-label="t().acts.rename"
    :danger="false"
    initial="field"
    keep
    :busy="prompts.rename.busy"
    :disabled="prompts.rename.draft.trim() === ''"
    @confirm="() => void prompts.submitRename()"
  >
    <c-field
      v-model="prompts.rename.draft"
      cell
      :label="t().nameField"
      :maxlength="PROMPT_PROFILE_NAME_MAX"
      data-testid="prompts-rename"
      @keydown="onRenameKey"
    />
  </c-confirm>
  <c-confirm
    v-model:open="prompts.removing.value"
    :title="`${t().deleteDialog.title(prompts.name.value)}${prompts.onThis.value.length > 0 ? ` ${t().deleteDialog.moves(t().standardName)}` : ''}`"
    :confirm-label="t().acts.delete"
    @confirm="() => void prompts.remove()"
  />
</template>

<style lang="sass" scoped>
// the page is a column of the block and the rows under it, the way the other sections' blocks are
.c-settings-prompts
  // the brush colours the modes' dots read
  +mask-stripes(false)
  display: flex
  flex-direction: column
  min-height: 100%

// the block's one row: the profile's name and who uses it at the left, the two controls at the right
.c-settings-prompts__top
  display: flex
  align-items: center
  gap: space(4)
  +page-padding
  +phone
    flex-direction: column
    align-items: stretch
    gap: space(3)

.c-settings-prompts__main
  flex: 1
  min-width: 0
  display: flex
  flex-direction: column
  gap: space(1)

.c-settings-prompts__title
  +text(title)

.c-settings-prompts__users
  +text(hint)
  overflow: hidden
  text-overflow: ellipsis
  white-space: nowrap

.c-settings-prompts__acts
  display: flex
  align-items: center
  gap: space(2)
  flex: none
  +phone
    justify-content: space-between

// the quiet button's words, not its box, stand on the line (the first control of a line that is not pushed to the end)
.c-settings-prompts__acts .c-settings-prompts__anchor
  +phone
    +words-on-line(space(3))

// the rows under the block stand on the page itself, one gap apart, each on the page's inset at both sides (the block's own row stands on it
// too), and the page takes the section's free height for the field
.c-settings-prompts__page
  +page-inset
  // the rows carry the page's side inset only: the gaps between them are the page's own
  --page-inset-y: 0
  display: flex
  flex: 1 1 auto
  flex-direction: column
  gap: space(4)
  min-width: 0

// the modes' row: the well (PC) or the select (phone) stands on the page's inset as the row's own padding
.c-settings-prompts__pick
  display: flex
  flex-direction: column
  +page-padding

.c-settings-prompts__group
  display: flex
  flex-direction: column
  gap: space(3)

// the sentence stands on the page's inset; the switch row takes the inset itself
.c-settings-prompts__says
  +page-padding
  +text(body, 3)

.c-settings-prompts__modes
  align-self: flex-start
  // the well's 2 and the item's 12 are taken back, so the first word stands on the line
  +words-on-line(space(.5) + space(3))
  +phone
    display: none

// the phone takes the modes as a select: one row across the page; its 8 are taken back on both sides, so its words stand on the lines
.c-settings-prompts__select
  display: none
  +phone
    display: inline-flex
    align-self: stretch
    +words-on-line(space(2))
    +words-on-line(space(2), right)

// the field takes the height the page leaves, eight lines at the least, and scrolls inside itself past it; it stands on the page's inset
// on both sides, so the scrollbar stands clear of the text
.c-settings-prompts__field
  display: flex
  flex: 1 1 auto
  flex-direction: column
  min-height: size(prompt-text-h)
  +page-padding

// the page's height is only its least (the section scrolls past it), so a percent height does not reach the text: the field's
// box and its text take the free height as flex items instead
.c-settings-prompts__field :deep(.c-field__control)
  display: flex
  flex-direction: column

.c-settings-prompts__field :deep(.c-field__input_multiline)
  flex: 1

// the note takes the row's free width, so «Скинути» stands at the right edge with the note or alone
.c-settings-prompts__foot
  display: flex
  align-items: center
  justify-content: flex-end
  gap: space(3)
  flex-wrap: wrap
  +page-padding

.c-settings-prompts__foot :deep(.c-button)
  white-space: nowrap

.c-settings-prompts__added
  +text(hint)
  flex: 1
  min-width: 0
</style>
