import { hubWords } from '../shared/lib/hub-words.ts';

import type { cSettingsCloud as ukSibling } from '../../../uk/web/widgets/c-settings-cloud.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/widgets/c-settings-cloud`. */
export const cSettingsCloud = {
  connect: 'Connect',
  server: 'Server',
  badAddress: 'Invalid address',
  urlChanged: 'Server address changed',
  urlNotSaved: 'Address not saved',
  apiKey: 'API key',
  keySet: 'Set',
  keyNone: 'None',
  forgetKey: 'Forget key',
  keyReplaced: 'Key replaced',
  keyNotSaved: 'Key not saved',
  keyDropped: 'Key removed',
  keyNotDropped: 'Key not removed',
  keyNotRestored: 'Key not restored',
  temperatureChanged: 'Temperature changed',
  knobNotSaved: 'Not saved',
  imageModels: 'Image models',
  agentsSpend: 'Agents’ spending',
  agentsSpendNote: 'Agents can order frames at your expense',
  monthlyLimit: 'Monthly limit, $',
  noLimit: 'no limit',
  limitNote: 'A frame past the limit is not made',
  limitRefused: 'Enter a sum above zero',
  limitNotSaved: 'The limit was not saved',
  activeNotSaved: 'The service was not saved',
  providerNotes: {
    fal: 'A cloud service for image models: each frame is paid from your fal account',
    openrouter: 'One key for many image models: each frame is paid from your OpenRouter account',
    openai: 'OpenAI’s GPT Image models: each frame is paid from your OpenAI account',
    together:
      'FLUX and other models on Together AI’s servers: each frame is paid from your account',
    recraft:
      'Recraft’s models for images and graphics: each frame is paid from your Recraft account',
    bfl: 'FLUX models from their maker: each frame is paid from your Black Forest Labs account',
    gemini: 'Nano Banana, Google’s image models: each frame is paid from your Gemini API account',
    ideogram:
      'Ideogram 4.6: images with exact text and edits with references, each frame is paid from your Ideogram account',
    runware:
      'FLUX, Krea and other fast models on Runware’s servers: each frame is paid from your Runware account',
    replicate:
      'FLUX, Ideogram, Recraft, Seedream and Qwen-Image on Replicate’s servers: each frame is paid from your Replicate account',
    higgsfield:
      'SOUL, Qwen Image, Ideogram, Recraft, Grok Imagine and Z-Image on Higgsfield’s servers: each frame is paid from your Higgsfield account',
    'openai-compatible': 'Any service that speaks OpenAI’s images API: by its address and your key',
  },
  providerTips: {
    fal: 'fal.ai’s models stand in the “Model” menu, in the “Servers” group. Each frame is paid from your fal account; the price shows on the button before a run.',
    openrouter:
      'OpenRouter’s image models stand in the “Model” menu, in the “Servers” group. Each frame is paid from your OpenRouter account; the price shows on the button before a run.',
    openai:
      'OpenAI’s models stand in the “Model” menu, in the “Servers” group. Each frame is paid from your OpenAI account; the price shows on the button before a run where OpenAI publishes one.',
    together:
      'Together AI’s models stand in the “Model” menu, in the “Servers” group. Each frame is paid from your Together account; the price shows on the button before a run where Together publishes one.',
    recraft:
      'Recraft’s models stand in the “Model” menu, in the “Servers” group. Each frame is paid from your Recraft account; the price shows on the button before a run.',
    bfl: 'The FLUX models stand in the “Model” menu, in the “Servers” group. Each frame is paid from your Black Forest Labs account; the price shows on the button before a run where Black Forest Labs publishes one.',
    gemini:
      'The Nano Banana models stand in the “Model” menu, in the “Servers” group. Each frame is paid from your Gemini API account; the price shows on the button before a run where Google publishes one.',
    ideogram:
      'The Ideogram models stand in the “Model” menu, in the “Servers” group. Each frame is paid from your Ideogram account; the price shows on the button before a run, and before each frame Ideogram names its price again, and only then is the frame sent for payment.',
    runware:
      'The Runware models stand in the “Model” menu, in the “Servers” group. Each frame is paid from your Runware account; the price shows on the button before a run, as Runware states it for a picture’s size. A frame with reference pictures has no price shown: Runware does not state one.',
    replicate:
      'Replicate’s official image models stand in the “Model” menu, in the “Servers” group. Each frame is paid from your Replicate account; the price shows on the button before a run, as the model’s page states it for a picture. Paste an API token from your Replicate account.',
    higgsfield:
      'Higgsfield’s image models stand in the “Model” menu, in the “Servers” group. Each frame is paid from your Higgsfield account; before each frame Higgsfield names its price, and only then is the frame sent for payment, so the button shows no price before a run. Paste the key as one line: the key ID, a colon, the secret.',
  },
  connectionType: 'Connection type',
  chooseProvider: 'Provider',
  providerMetas: {
    fal: '1000+ models',
    openrouter: '60+ image models',
    openai: 'GPT Image',
    together: 'FLUX and more',
    recraft: 'Recraft V4',
    bfl: 'FLUX',
    gemini: 'Nano Banana',
    ideogram: 'Ideogram 4.6',
    runware: 'FLUX, Krea and more',
    replicate: 'FLUX, Ideogram, Seedream',
    higgsfield: 'SOUL, Qwen Image, Z-Image',
    'openai-compatible': 'by address',
  },
  connected: 'Connected',
  address: 'Address',
  addressExample: 'https://api.example.com/v1',
  check: 'Check',
  serviceUnreachable: 'The service does not answer',
  serviceTimeout: 'The service did not answer in time',
  serviceRedirects: 'The service redirects to another address: type that one',
  connectionNotSaved: 'The connection was not saved',
  modelsCount: (n: number): string => `Models: ${String(n)}`,
  models: 'Models',
  modelsAsked: 'Asking for the models…',
  modelsNotRead: 'The models could not be read',
  searchModels: 'Find a model',
  moreModels: (n: number): string => `${String(n)} more`,
  modelName: 'Model name',
  modelNameAbsent: 'Not in the list? Type a name',
  modelNameExample: 'gpt-image-1',
  addModel: 'Add',
  modelsNotSaved: 'The models were not saved',
  connectionNotRemoved: 'The connection was not removed',
  keyIsSet: 'Key set',
  removeConnection: 'Remove connection',
  getKey: 'Get a key',
  keyRefused: hubWords.keys.civitai.refused,
  nextOtherServer: 'Next: “Other server” in the panel’s “Assistant” menu',
  nextPickModel: 'Next: pick a model in the panel’s “Assistant” menu',
} satisfies Words<typeof ukSibling>;
