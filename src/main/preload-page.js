'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('__autodomNativeBridge', {
  rpc: (token, action, payload) =>
    ipcRenderer.invoke('autodom:page-rpc', { token, action, payload }),
  hudAction: (token, action, payload) =>
    ipcRenderer.invoke('autodom:hud-action', { token, action, payload }),
  loginCapture: (token, payload) =>
    ipcRenderer.invoke('autodom:login-capture', { token, payload }),
  pageFileDetected: (token, payload) =>
    ipcRenderer.invoke('autodom:page-file-detected', { token, payload }),
});
