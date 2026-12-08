// The compose feature: the parameters panel's composer: what the panel reads and does, its draft, the estimate and the
// helper calls (an LLM fix, the trigger words) behind one provide and inject.

export { provideComposer, useComposer } from './composer.ts';
export type { Composer } from './composer.ts';
export { ownChoice } from '@onart/contracts';
export { COUNT_RANGE, useDraftStore } from './draft-store.ts';
export { keepDraft, studioDraftSeam } from './draft-persist.ts';
export type { DraftSeam } from './draft-persist.ts';
export { rememberTile, returnToTile } from './prompt-return.ts';
export { useReadiness, useReadinessHere } from './readiness.ts';
export { usePanelMemory, usePanelMemoryModels } from './panel-memory.ts';
export { quiet } from './draft-burst.ts';
export { errorToast, helperBusy } from './error-text.ts';
export { missingWord, useAssistantGap } from './assistant-gap.ts';
export type { AssistantGap } from './assistant-gap.ts';
export { useGenerate } from './generate.ts';
export { questionText } from './matrix.ts';
export { detailOnlyOf } from './detail-act.ts';
export { makesOneFrame } from './request.ts';
export { generateGateOf } from './generate-gate.ts';
export { useInstallModel } from './install-model.ts';
export type { GenerateOutcome } from './generate-send.ts';
export {
  beginHelperCall,
  endHelperCall,
  helperCancelledText,
  helperCancelled,
  helperLanguage,
  helperLoras,
  helperNote,
  helperPictures,
  helperSamplingOf,
  llmFix,
  llmFixIsPcOnly,
  useHelperPhase,
} from './helper-task.ts';
export { helperDepartedOf, useHelperSampling } from './helper-sampling.ts';
export type { HelperSampling } from './helper-sampling.ts';
export { useAreaActs } from './area-acts.ts';
export { dropSides } from './drop-sides.ts';
export type { DropSide } from './drop-sides.ts';
export { panelSummary, useFillPanel } from './fill-panel.ts';
export { pickedFiles, useIntake } from './intake.ts';
export { draftZones, useNamedIntake } from './named-intake.ts';
export { refsRefusalWords, refsZoneOf, useIntakeDoors } from './intake-doors.ts';
export { useForgetEndedSession } from './session-panel.ts';
export { requestSourceFrameOf } from './frame-request.ts';
export { useOtherModelChoices } from './other-model.ts';
export { useRecommendedLoras } from './lora-recommended.ts';
export { cutAtWord, TRIGGER_CHIP_MAX, triggerFolders } from './lora-triggers.ts';
export type { TriggerFolder } from './lora-triggers.ts';
export {
  formatStrength,
  LORA_STRENGTH,
  loraStem,
  nudgeStrength,
  parseStrength,
  syncLoras,
} from './loras.ts';
export {
  departedOf,
  profileCfg,
  profileMeta,
  RECOMMENDED_ROW,
  recommendedEntries,
} from './profiles.ts';
export { departedKnobs, knobCellsOf, knobRowsOf, withKnob } from './knob-cells.ts';
export type { KnobCell } from './knob-cells.ts';
export { cfgWithNegative, useProfilePage } from './profile-page.ts';
export { requestOfTurn } from './frame-request.ts';
export {
  baseOn,
  editsWithBase,
  holdsOnlyBase,
  modelNeedsPicture,
  needsPicture,
  ownStrength,
  refChipLabel,
  refLimit,
  refsFull,
  takesReferences,
  usesMask,
} from './mode.ts';
export { useSizeControl } from './size-control.ts';
export { useRemovals } from './removal.ts';
export { insertSnippet } from './text-insert.ts';
export { useDescribeFrame } from './use-describe.ts';
export { nothingWritten, writerGateOf } from './writer-gate.ts';
export { replaceFieldText } from './replace-text.ts';
export {
  chipFollowFlips,
  presetDeleteFlips,
  presetRenameFlips,
  presetSaveFlips,
  presetUpdateFlips,
} from './preset-acts.ts';
export { usePresetScope } from './preset-scope.ts';
