const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('symphonyDesktop', {
  isDesktop: true,
  platform: process.platform,
  onPowerStateChange: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => {
      if (payload && typeof payload === 'object') {
        callback({
          screenOn: payload.screenOn !== false,
          idleMs: typeof payload.idleMs === 'number' ? payload.idleMs : 0,
        });
      }
    };
    ipcRenderer.on('symphony-power-state', listener);
    return () => {
      ipcRenderer.removeListener('symphony-power-state', listener);
    };
  },
});
