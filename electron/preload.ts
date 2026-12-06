import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electronAPI', {
  loadData: () => ipcRenderer.invoke('data:load'),
  saveData: (json: string) => ipcRenderer.invoke('data:save', json),
  getDataPath: () => ipcRenderer.invoke('data:getPath'),
  chooseDataDir: () => ipcRenderer.invoke('data:chooseDataDir'),
  exportJson: (json: string, suggestedName?: string) =>
    ipcRenderer.invoke('data:exportJson', json, suggestedName),
  importJson: () => ipcRenderer.invoke('data:importJson'),
  openEAccountFile: () => ipcRenderer.invoke('dialog:openEAccountFile'),
  fetchFunds: (codes: string[]) => ipcRenderer.invoke('quotes:fetchFunds', codes),
  fetchExchange: (codes: string[]) => ipcRenderer.invoke('quotes:fetchExchange', codes),
  fetchFundHistory: (codes: string[]) =>
    ipcRenderer.invoke('quotes:fetchFundHistory', codes),
  fetchExchangeHistory: (codes: string[]) =>
    ipcRenderer.invoke('quotes:fetchExchangeHistory', codes),
  onQuoteProgress: (cb: (ev: unknown) => void) => {
    const listener = (_e: unknown, ev: unknown) => cb(ev);
    ipcRenderer.on('quotes:progress', listener);
    return () => ipcRenderer.removeListener('quotes:progress', listener);
  },
});
