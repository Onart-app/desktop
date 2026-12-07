<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { useAgentSkill, useAgentStatus } from '../../../entities/agent/index.ts';
import { saveTextFile } from '../../../shared/lib/index.ts';
import { CIconButton, showToast } from '../../../shared/ui/index.ts';
import { skillPath, skillStub } from '../agent-view.ts';

/**
 * `<c-agent-skill />` — the «Скіл onart» cell of the «Агент» section, under «CLI» (and on the first-run agents screen): a cell like a block's (`c-agent-snippet`), the skill's path in mono as its
 * value (selectable, for an agent to read in place) and «Зберегти» in the cell's one trailing slot — the skill as a file named
 * `SKILL.md`, a stub that sends the agent to `onart skill` (`skillStub`) (the folder `onart/` is the agent's to make). The text is `agent.skill` (`apps/cli/skill/onart/SKILL.md`); a build that
 * carries none says «Немає в цій збірці» and draws no button. The parent places it.
 */
const t = () => w().web.widgets.cSettingsAgent;
const skill = useAgentSkill();
const status = useAgentStatus();

/** Saves the skill as a file and says whether the browser took it. */
function save(): void {
  const text = skill.data.value?.text;
  if (text !== undefined) {
    showToast({
      text: saveTextFile('SKILL.md', skillStub(text, status.data.value?.paths))
        ? t().skill.saved
        : t().notSaved,
    });
  }
}
</script>

<template>
  <div class="c-agent-skill" data-testid="agent-skill">
    <span class="c-agent-skill__caption">{{ t().skill.caption }}</span>
    <span
      v-if="skill.isError.value"
      class="c-agent-skill__value c-agent-skill__value_missing"
      data-testid="agent-skill-missing"
      >{{ t().skill.missing }}</span
    >
    <template v-else-if="skill.data.value">
      <span class="c-agent-skill__value" data-testid="agent-skill-path">{{
        skillPath(status.data.value?.paths)
      }}</span>
      <span class="c-agent-skill__trailing">
        <c-icon-button
          icon="save"
          :label="t().skill.save"
          data-testid="agent-skill-save"
          @click="save"
        />
      </span>
    </template>
  </div>
</template>

<style lang="sass" scoped>
// the same cell as a block: label over value, the one trailing slot
.c-agent-skill
  +cell
  user-select: text
  +still

.c-agent-skill__caption
  +cell(label)

.c-agent-skill__value
  grid-area: value
  min-width: 0
  +code

.c-agent-skill__value_missing
  font-family: inherit
  +text(body, 3)

.c-agent-skill__trailing
  +cell-button-slot
</style>
