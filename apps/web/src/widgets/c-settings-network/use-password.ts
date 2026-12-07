import { PASSWORD_MAX, PASSWORD_MIN } from '@onart/contracts';

import { usePasswordOn, usePasswordSet, useSettingSwitch } from '../../entities/settings/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { judgePassword, passwordFormWords } from './network-view.ts';
import { usePasswordDraft } from './use-password-draft.ts';

/**
 * The «Пароль» row of the «Мережа» section: two settings in two cells, the switch (`access.passwordOn`) and the
 * field (`access.password`). The field works whether the switch is on or off. It commits when focus leaves it or on Enter (`commit`,
 * the way the port's field does): empty changes nothing, a draft is judged here first (`judgePassword`, the contract's length) and
 * a refusal stays under the field with the typed text; Esc takes the edit back. A save is ONE `settings.set {access:{password}}`;
 * the FIRST one (no password stored yet) also carries `passwordOn: true`, so a first valid save turns the switch on. The
 * password lives only in the field's draft (`use-password-draft.ts`), cleared after a save and as the section goes; it is never
 * sent to the journal, a toast or a log. The switch pressed on with no password stored stays off: `ask` puts the focus in the
 * field and the note says to set the password first (`afterFirst` runs once that first password is saved, when the access switch
 * was the one that asked). The view follows `settings.changed`, never the answer.
 */
export function usePassword(afterFirst?: () => void | Promise<void>) {
  // the raw client, not a mutation: a mutation would keep the typed password in the query cache as its variables
  const { client } = useStudioApi();
  const isSet = usePasswordSet();
  const state = usePasswordDraft();
  let busy = false;

  const { on, pickSwitch } = useSettingSwitch(usePasswordOn(), (next) =>
    client.settings.set({ access: { passwordOn: next } }),
  );

  /** The password switch: on with no password stored asks for one and stays off; every other press is ONE `settings.set`. */
  async function setOn(next: boolean): Promise<void> {
    if (next && !isSet.value) {
      state.ask();
      return;
    }
    await pickSwitch(next);
  }

  /** Sends the draft as ONE `settings.set`; answers whether the studio took it. */
  async function send(first: boolean): Promise<boolean> {
    busy = true;
    const password = state.draft.value;
    try {
      await client.settings.set({
        access: first ? { password, passwordOn: true } : { password },
      });
      return true;
    } catch {
      state.refusal.value = passwordFormWords().notSaved;
      return false;
    } finally {
      busy = false;
    }
  }

  /**
   * Focus left the field, or Enter: answers `true` when the draft was refused (the caret goes back into the field, so Esc
   * takes the edit back). Empty changes nothing.
   */
  async function commit(): Promise<boolean> {
    if (busy) {
      return false;
    }
    if (state.draft.value === '') {
      state.refusal.value = null;
      state.dropAsk();
      return false;
    }
    const verdict = judgePassword(state.draft.value, PASSWORD_MIN, PASSWORD_MAX);
    if (verdict !== null) {
      state.refusal.value = verdict;
      return true;
    }
    const first = !isSet.value;
    if (!(await send(first))) {
      return true;
    }
    const turnAccessOn = first && state.accessAsked();
    state.clear();
    if (turnAccessOn) {
      await afterFirst?.();
    }
    return false;
  }

  return {
    draft: state.draft,
    shown: state.shown,
    /** The switch as drawn (the stored `access.passwordOn`). */
    on,
    /** Whether a password is stored: the field shows dots for it. */
    isSet,
    /** The note on the field's label line: a refusal, else the ask. */
    note: state.note,
    focusTick: state.focusTick,
    ask: state.ask,
    dropAsk: state.dropAsk,
    edit: state.edit,
    onEscape: state.onEscape,
    commit,
    setOn,
  };
}
