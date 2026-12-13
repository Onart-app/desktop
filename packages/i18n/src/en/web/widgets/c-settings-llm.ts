import type { cSettingsLlm as ukSibling } from '../../../uk/web/widgets/c-settings-llm.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/widgets/c-settings-llm`. */
export const cSettingsLlm = {
  tabs: {
    params: 'Parameters',
  },
  files: 'Files',
  noModels: 'No models',
  quants: 'Quants',
  vision: 'Vision',
  context: 'Context',
  notStarted: 'The model did not start',
  paramsNotSaved: 'Parameters not saved: try again',
  paramsChanged: 'Assistant parameters changed',
  quantChanged: 'Model quant changed',
  quantNotSaved: 'Quant not saved: try again',
} satisfies Words<typeof ukSibling>;
