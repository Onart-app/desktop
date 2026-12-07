/**
 * The Ukrainian words of `web/shared/lib/credit-words`: the states of credit and limits (`CREDIT_STATES`), one table every surface reads
 * (the generate button, the queue row, the toast, the settings). `row` is the short word of a queue row, `text` the sentence of a
 * tooltip, a toast and a settings note.
 */
export const creditWords = {
  'no-key': {
    row: 'немає ключа',
    text: 'Немає ключа сервера: додайте його в «Хмарні моделі» налаштувань',
  },
  off: { row: 'сервер вимкнено', text: 'Сервер вимкнено в «Хмарні моделі» налаштувань' },
  'price-unknown': {
    row: 'ціна невідома',
    text: 'Ціну кадру не вдалося дізнатися, тож місячний ліміт не можна перевірити',
  },
  'limit-reached': { row: 'понад ліміт', text: 'Запит перевищить місячний ліміт витрат' },
  balance: { row: 'немає коштів', text: 'На рахунку сервера немає коштів' },
  auth: { row: 'ключ не підійшов', text: 'Сервер не прийняв ключ' },
};
