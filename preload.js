const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  setPeriod: (p) => ipcRenderer.invoke('set-period', p),
  snapshot: () => ipcRenderer.invoke('snapshot'),
  rescan: () => ipcRenderer.invoke('rescan'),
  refreshPrices: () => ipcRenderer.invoke('refresh-prices'),
  setLeague: (l) => ipcRenderer.invoke('set-league', l),
  leagues: () => ipcRenderer.invoke('leagues'),
  pickLog: () => ipcRenderer.invoke('pick-log'),
  patchRun: (key, patch) => ipcRenderer.invoke('patch-run', { key, patch }),
  setDefault: (activity, patch) => ipcRenderer.invoke('set-default', { activity, patch }),
  dropRun: (key) => ipcRenderer.invoke('drop-run', key),
  resetAll: () => ipcRenderer.invoke('reset-all'),
  addCraft: (c) => ipcRenderer.invoke('add-craft', c),
  patchCraft: (id, patch) => ipcRenderer.invoke('patch-craft', { id, patch }),
  dropCraft: (id) => ipcRenderer.invoke('drop-craft', id),
  priceSearch: (q) => ipcRenderer.invoke('price-search', q),
  setSetting: (k, v) => ipcRenderer.invoke('set-setting', { k, v }),
  setOnTop: (v) => ipcRenderer.invoke('always-on-top', v),
  exportCsv: (cat) => ipcRenderer.invoke('export-csv', { cat }),
  exportAll: () => ipcRenderer.invoke('export-all-csv'),
  exportXlsx: (cat, pick) => ipcRenderer.invoke('export-xlsx', { cat, pick }),
  exportXlsxAll: () => ipcRenderer.invoke('export-xlsx-all'),
  ask: (opts) => ipcRenderer.invoke('confirm', opts),
  openDataDir: () => ipcRenderer.invoke('open-data-dir'),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  onState: (cb) => ipcRenderer.on('state', (e, s) => cb(s))
});
