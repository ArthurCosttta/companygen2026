const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('companygenDesktop', Object.freeze({
  isDesktop: true,
  openWhatsAppExternal: () => ipcRenderer.invoke('companygen:open-whatsapp'),
  readWhatsAppIdentity: () => ipcRenderer.invoke('companygen:whatsapp-identity'),
  pollWhatsAppInbox: () => ipcRenderer.invoke('companygen:whatsapp-poll-inbox'),
  settleWhatsAppMessage: (payload) => ipcRenderer.invoke('companygen:whatsapp-settle-message', payload),
  extractWhatsAppAudio: (payload) => ipcRenderer.invoke('companygen:whatsapp-extract-audio', payload),
  extractWhatsAppImage: (payload) => ipcRenderer.invoke('companygen:whatsapp-extract-image', payload),
  transcribeLocalAudio: (payload) => ipcRenderer.invoke('companygen:transcribe-local-audio', payload),
  describeLocalImage: (payload) => ipcRenderer.invoke('companygen:describe-local-image', payload),
  sendWhatsAppReply: (payload) => ipcRenderer.invoke('companygen:whatsapp-send-reply', payload),
  repairWhatsAppWebview: () => ipcRenderer.invoke('companygen:whatsapp-repair'),
  logoutWhatsAppWebview: () => ipcRenderer.invoke('companygen:whatsapp-logout'),
  showWindow: (tab) => ipcRenderer.invoke('companygen:show-window', tab),
  quitApp: () => ipcRenderer.invoke('companygen:quit-app'),
  notifyDesktop: (payload) => ipcRenderer.invoke('companygen:notify-desktop', payload),
  setTrayStatus: (payload) => ipcRenderer.invoke('companygen:set-tray-status', payload),
  getHealthSnapshot: () => ipcRenderer.invoke('companygen:get-health-snapshot'),
  onWhatsappTypingProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('companygen:wa-typing-progress', listener);
    return () => ipcRenderer.removeListener('companygen:wa-typing-progress', listener);
  },
  onManualHumanReply: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('companygen:wa-manual-human-reply', listener);
    return () => ipcRenderer.removeListener('companygen:wa-manual-human-reply', listener);
  },
  onUpdaterStatus: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('companygen:updater-status', listener);
    return () => ipcRenderer.removeListener('companygen:updater-status', listener);
  },
  installDesktopUpdate: () => ipcRenderer.invoke('companygen:install-update'),
}));
