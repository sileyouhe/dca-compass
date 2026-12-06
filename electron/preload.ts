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
});
