import { common } from '../../common.ts';

/** The Ukrainian words of `web/widgets/c-settings-llm`. */
export const cSettingsLlm = {
  /** The head of the model's parameters. */
  tabs: {
    params: common.parameters,
  },
  /** The head of a model's files, shared by the model catalogs. */
  files: 'Файли',
  /** The strip of an empty catalog (the other catalogs read it too). */
  noModels: common.noModels,
  /** The hub detail's groups. */
  quants: 'Кванти',
  vision: common.vision,
  /** The assistant's context length, in the read-only list of parameters. */
  context: common.context,
  /** The toasts and the act of the parameters. */
  notStarted: 'Модель не запущено',
  paramsNotSaved: 'Параметри не збережено: спробуй ще раз',
  paramsChanged: 'Параметри асистента змінено',
  /** The action history's row of a quant picked on a model's page. */
  quantChanged: 'Квант моделі змінено',
  /** A quant pick the studio refused: the chosen row stays where it was. */
  quantNotSaved: 'Квант не збережено: спробуй ще раз',
};
