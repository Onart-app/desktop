/*
 * Setup file of the SPA's tests: every test file starts in Ukrainian, whatever language happy-dom's `navigator` claims (en-US), so
 * the words a test asserts are the source tree's. A test of English switches itself (`setLanguage('en')`) and puts Ukrainian back.
 */
import { setLanguage } from '../shared/i18n/index.ts';

await setLanguage('uk', ['uk-UA']);
