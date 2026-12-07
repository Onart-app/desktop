import { w } from '../../i18n/index.ts';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { useEngineAct, useEngineStepAsk } from '../../lib/index.ts';
import { toastEngineMissing } from './engine-missing-toast.ts';
import { clearToasts, toasts } from './toasts.ts';

beforeEach(() => {
  setActivePinia(createPinia());
  clearToasts();
});
afterEach(() => {
  clearToasts();
  (window as unknown as { happyDOM: { setURL: (url: string) => void } }).happyDOM.setURL(
    'http://localhost:3000/',
  );
});

const openedFrom = (host: string): void => {
  (window as unknown as { happyDOM: { setURL: (url: string) => void } }).happyDOM.setURL(
    `http://${host}:9240/`,
  );
};

describe('toastEngineMissing', () => {
  it('offers «Завантажити рушій» on the PC, and the button asks the page for the engine step', () => {
    openedFrom('127.0.0.1');
    toastEngineMissing();
    toastEngineMissing();
    expect(toasts).toHaveLength(1);
    const toast = toasts[0];
    expect(toast?.text).toBe(w().web.shared.lib.engineWords.engineMissing);
    expect(toast !== undefined && 'action' in toast ? toast.action?.label : null).toBe(
      w().common.engineDownload,
    );

    const ask = useEngineStepAsk();
    expect(ask.seq).toBe(0);
    if (toast !== undefined && 'action' in toast) {
      toast.action?.run();
    }
    expect(ask.seq).toBe(1);
  });

  it('offers «Підключити сервер», never the download, for a PC with no video card', () => {
    openedFrom('127.0.0.1');
    useEngineAct().keep('none');
    toastEngineMissing();
    const toast = toasts[0];
    expect(toast !== undefined && 'action' in toast ? toast.action?.label : null).toBe(
      w().common.connectServer,
    );

    const ask = useEngineStepAsk();
    if (toast !== undefined && 'action' in toast) {
      toast.action?.run();
    }
    expect(ask.seq).toBe(1);
    expect(ask.serve()).toBe('connect-server');
  });

  it('says it is the PC’s to download on another device, with no button', () => {
    openedFrom('192.168.1.20');
    toastEngineMissing();
    const toast = toasts[0];
    expect(toast?.text).toBe(w().common.withPcOnly(w().web.shared.lib.engineWords.engineMissing));
    expect(toast !== undefined && 'action' in toast).toBe(false);
  });
});
