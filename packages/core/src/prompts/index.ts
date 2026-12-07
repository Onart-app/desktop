// The prompts module: prompt correction through a chat model behind the standard OpenAI API.
export {
  makeCorrectPrompt,
  makeDescribePrompt,
  makeDetailPrompts,
  makeInspectLlm,
  makeListLlmModels,
} from './application/prompt-use-cases.ts';
export type {
  CorrectPrompt,
  DescribePrompt,
  DetailPrompts,
  InspectLlm,
  ListLlmModels,
} from './application/prompt-use-cases.ts';
export type {
  LlmChatRequest,
  LlmClient,
  LlmInspection,
  LlmSampling,
  LlmUsage,
  LlmSettings,
  LlmSettingsSource,
  PictureSource,
  PicturesSwitch,
  PromptManifestSource,
  PromptTextSource,
  LoraBrief,
  LoraBriefSource,
  LorasBlockReport,
} from './application/ports.ts';
export { areaTextOf, areaTextsOf, shippedAreaText, shippedTextOf } from './domain/area-prompts.ts';
export {
  promptProfileOf,
  promptRoutesOf,
  promptSeesPictures,
  promptSetOf,
  promptTextsInForce,
} from './domain/prompt-set.ts';
export { applyPromptsPatch } from './domain/prompt-profiles.ts';
export { promptTargetOf, promptTextOf, shippedPromptText } from './domain/system-prompt.ts';
export type { PromptTarget, PromptTextOverrides } from './domain/system-prompt.ts';
