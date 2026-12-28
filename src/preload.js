const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('games_', {
  call: async (name, ...args) => {
    const r = await ipcRenderer.invoke('api', name, args);
    if (r.error) throw new Error(r.error);
    return r.value;
  },
  on: (fn) => ipcRenderer.on('change', () => fn()),
});
