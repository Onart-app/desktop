<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { PASSWORD_WORDS } from '../../../entities/settings/index.ts';
import { CSettingRow, CSwitch } from '../../../shared/ui/index.ts';
import type { usePassword } from '../use-password.ts';

/**
 * `<c-network-password :password="password" />` — the «Увімкнути авторизацію» switch row of the «Мережа» section: the password other devices must
 * enter before the studio shows them anything (`c-setting-row`: «Увімкнути авторизацію», the one honest description, the `c-switch`). The field
 * that sets it is `c-network-password-field`; `use-password.ts` owns the rules and the state, and the section passes it in because
 * the access switch asks for the first password through it. `readonly` (another device, where `settings.set` is not allowed) draws the
 * setting row's fact: «Авторизація» and «Увімкнено» / «Вимкнено», with no description. The parent places it.
 */
const props = defineProps<{ password: ReturnType<typeof usePassword>; readonly?: boolean }>();
const password = props.password;
</script>

<template>
  <c-setting-row
    :title="PASSWORD_WORDS.title"
    :description="readonly ? undefined : PASSWORD_WORDS.description"
    :value="readonly ? w().common.onOffWord(password.on.value) : undefined"
    data-testid="network-password-row"
  >
    <c-switch
      :label="PASSWORD_WORDS.title"
      :model-value="password.on.value"
      data-testid="network-password-switch"
      @update:model-value="(value) => void password.setOn(value)"
    />
  </c-setting-row>
</template>
